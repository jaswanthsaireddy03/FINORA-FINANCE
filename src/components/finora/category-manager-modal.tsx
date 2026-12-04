"use client";

import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { useCategories, useDeleteCategory, useSaveCategory } from "@/lib/hooks";
import { CATEGORY_COLOR_PALETTE } from "@/lib/constants";
import { CategoryIcon, ConfirmDialog } from "@/components/finora/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { Category, TxType } from "@/lib/types";
import { Check, Pencil, Plus, Tag, Trash2 } from "lucide-react";

const schema = z.object({
  name: z.string().trim().min(1, "Category name is required").max(40, "Keep it under 40 characters"),
  color: z.string(),
});

type FormValues = z.infer<typeof schema>;

export function CategoryManagerModal({
  open, onOpenChange, defaultType = "EXPENSE",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultType?: TxType;
}) {
  const [type, setType] = useState<TxType>(defaultType);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Category | null>(null);

  useEffect(() => {
    if (open) {
      setType(defaultType);
      setEditingId(null);
    }
  }, [open, defaultType]);

  const { data: categories, isLoading } = useCategories(type);
  const saveCategory = useSaveCategory();
  const deleteCategory = useDeleteCategory();

  const cats = useMemo(() => categories ?? [], [categories]);

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { name: "", color: CATEGORY_COLOR_PALETTE[0] },
  });

  const startEdit = (c: Category) => {
    setEditingId(c.id);
    form.reset({ name: c.name, color: c.color ?? CATEGORY_COLOR_PALETTE[0] });
  };
  const startCreate = () => {
    setEditingId(null);
    form.reset({ name: "", color: CATEGORY_COLOR_PALETTE[Math.floor(Math.random() * CATEGORY_COLOR_PALETTE.length)] });
  };

  const onSubmit = async (values: FormValues) => {
    try {
      await saveCategory.mutateAsync({ id: editingId ?? undefined, name: values.name, type, color: values.color });
      toast.success(editingId ? "Category updated." : `Category "${values.name}" created.`);
      startCreate();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save the category.");
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      const res = await deleteCategory.mutateAsync(deleteTarget.id);
      toast.success(
        `Category deleted. ${res.reassigned > 0 ? `${res.reassigned} transaction${res.reassigned > 1 ? "s" : ""} moved to "Other".` : ""}`
      );
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete the category.");
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        {/* max-h + flex column: the middle content area is the only scrollable
            region (min-h-0 lets it shrink inside the clamped sheet), so the
            tabs and the Done footer always stay visible — desktop and mobile. */}
        <DialogContent className="max-w-lg max-h-[92dvh] max-md:max-h-[94dvh] flex flex-col p-0 gap-0">
          <DialogHeader className="px-6 pt-6 pb-4 border-b border-border/70">
            <DialogTitle className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/12 text-primary border border-primary/25">
                <Tag size={16} />
              </span>
              Manage Categories
            </DialogTitle>
            <DialogDescription className="mt-1.5 text-xs leading-relaxed">
              Create, rename or delete categories. Deleting a category moves its transactions to a matching
              &quot;Other&quot; category — no data is lost.
            </DialogDescription>
          </DialogHeader>

          <div className="px-6 pt-4">
            <Tabs value={type} onValueChange={(v) => { setType(v as TxType); startCreate(); }}>
              <TabsList className="grid grid-cols-2 w-full">
                <TabsTrigger value="EXPENSE">Expense Categories</TabsTrigger>
                <TabsTrigger value="INCOME">Income Sources</TabsTrigger>
              </TabsList>
            </Tabs>
          </div>

          <div className="flex-1 min-h-0 space-y-4 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6">
            {/* Create / edit form */}
            <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="rounded-xl border border-border/70 bg-muted/20 p-4 space-y-3.5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold">{editingId ? "Edit category" : "New category"}</p>
                {editingId && (
                  <button type="button" onClick={startCreate} className="text-xs text-primary hover:underline">
                    + New instead
                  </button>
                )}
              </div>
              <div>
                <Label htmlFor="cat-name">Name</Label>
                <Input id="cat-name" placeholder={type === "INCOME" ? "e.g. Dividends" : "e.g. Pet Care"} className="mt-1.5"
                  {...form.register("name")} />
                {form.formState.errors.name?.message && (
                  <p className="mt-1.5 text-xs text-destructive">{form.formState.errors.name.message}</p>
                )}
              </div>
              <div>
                <Label>Color</Label>
                <div className="mt-2 flex flex-wrap gap-2" role="radiogroup" aria-label="Category color">
                  {CATEGORY_COLOR_PALETTE.map((color) => (
                    <button
                      key={color}
                      type="button"
                      role="radio"
                      aria-checked={form.watch("color") === color}
                      onClick={() => form.setValue("color", color)}
                      className="flex h-7 w-7 items-center justify-center rounded-full border-2 transition-transform hover:scale-110"
                      style={{ backgroundColor: color, borderColor: form.watch("color") === color ? "var(--foreground)" : "transparent" }}
                    >
                      {form.watch("color") === color && <Check size={13} color="#fff" />}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex justify-end gap-2">
                {editingId && (
                  <Button type="button" variant="ghost" size="sm" onClick={startCreate}>Cancel edit</Button>
                )}
                <Button type="submit" size="sm" disabled={saveCategory.isPending} className="font-medium">
                  {editingId ? <><Pencil size={13} className="mr-1" /> Update</> : <><Plus size={13} className="mr-1" /> Create</>}
                </Button>
              </div>
            </form>

            {/* List */}
            {isLoading ? (
              <div className="grid grid-cols-2 gap-2">
                {[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="h-10 rounded-lg bg-muted/50 animate-pulse" />)}
              </div>
            ) : cats.length === 0 ? (
              <p className="text-xs text-muted-foreground text-center py-6">No categories of this type yet.</p>
            ) : (
              <ScrollArea className="max-h-64 rounded-lg border border-border/60">
                <div className="divide-y divide-border/50">
                  {cats.map((c) => (
                    <div key={c.id} className="flex items-center gap-3 px-3 py-2">
                      <span className="flex h-7 w-7 items-center justify-center rounded-lg shrink-0"
                        style={{ backgroundColor: `${c.color ?? "#64748b"}22`, color: c.color ?? "#64748b" }}>
                        <CategoryIcon category={c} size={14} />
                      </span>
                      <span className="flex-1 text-sm truncate">{c.name}</span>
                      {c.isCustom && <Badge variant="secondary" className="text-[0.6rem] px-1.5">custom</Badge>}
                      <div className="flex items-center gap-1 shrink-0">
                        <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={`Edit ${c.name}`} onClick={() => startEdit(c)}>
                          <Pencil size={13} />
                        </Button>
                        <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive hover:text-destructive"
                          aria-label={`Delete ${c.name}`} onClick={() => setDeleteTarget(c)}>
                          <Trash2 size={13} />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              </ScrollArea>
            )}
          </div>

          <div className="border-t border-border/70 px-5 py-4 flex justify-end sm:px-6 max-md:pb-[calc(1rem+env(safe-area-inset-bottom))]">
            <Button variant="ghost" onClick={() => onOpenChange(false)}>Done</Button>
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title={`Delete "${deleteTarget?.name}"?`}
        description="Transactions in this category will be moved to a matching 'Other' category so nothing is lost. Category budgets for it will be removed."
        confirmLabel="Delete Category"
        onConfirm={() => void confirmDelete()}
        loading={deleteCategory.isPending}
      />
    </>
  );
}
