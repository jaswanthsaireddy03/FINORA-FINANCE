"use client"

import * as React from "react"
import * as DialogPrimitive from "@radix-ui/react-dialog"
import { XIcon } from "lucide-react"

import { cn } from "@/lib/utils"

function Dialog({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />
}

function DialogTrigger({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />
}

function DialogPortal({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />
}

function DialogClose({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />
}

function DialogOverlay({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn(
        "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px] touch-none overscroll-none",
        className
      )}
      {...props}
    />
  )
}

let openDialogCount = 0
let savedStyles: {
  htmlOverflowY: string
  htmlOverscroll: string
  bodyOverflowY: string
  bodyPaddingRight: string
} | null = null

function DialogScrollLock() {
  React.useEffect(() => {
    const bridge = (window as Window & { FinoraNative?: { setModalOpen?: (open: boolean) => void } }).FinoraNative
    if (openDialogCount === 0) {
      const html = document.documentElement
      const body = document.body
      const scrollbarWidth = window.innerWidth - html.clientWidth
      savedStyles = {
        htmlOverflowY: html.style.overflowY,
        htmlOverscroll: html.style.overscrollBehaviorY,
        bodyOverflowY: body.style.overflowY,
        bodyPaddingRight: body.style.paddingRight,
      }
      html.style.overflowY = "hidden"
      html.style.overscrollBehaviorY = "none"
      body.style.overflowY = "hidden"
      if (scrollbarWidth > 0) {
        body.style.paddingRight = `${scrollbarWidth}px`
      }
      bridge?.setModalOpen?.(true)
    }
    openDialogCount += 1

    return () => {
      openDialogCount = Math.max(0, openDialogCount - 1)
      if (openDialogCount === 0 && savedStyles) {
        const html = document.documentElement
        const body = document.body
        html.style.overflowY = savedStyles.htmlOverflowY
        html.style.overscrollBehaviorY = savedStyles.htmlOverscroll
        body.style.overflowY = savedStyles.bodyOverflowY
        body.style.paddingRight = savedStyles.bodyPaddingRight
        savedStyles = null
        bridge?.setModalOpen?.(false)
      }
    }
  }, [])

  return null
}

function DialogContent({
  className,
  children,
  showCloseButton = true,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  showCloseButton?: boolean
}) {
  return (
    <DialogPortal data-slot="dialog-portal">
      <DialogScrollLock />
      <DialogOverlay />
      <DialogPrimitive.Content
        data-slot="dialog-content"
        className={cn(
          "bg-background data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 fixed top-[50%] left-[50%] z-50 grid w-full max-w-[calc(100%-2rem)] translate-x-[-50%] translate-y-[-50%] gap-4 rounded-lg border p-6 shadow-lg duration-200 sm:max-w-lg overscroll-contain",
          // Mobile presentation (<768px): edge-to-edge bottom sheet with a
          // slide-up entrance — the native app pattern. Desktop (lg+) and the
          // centered-dialog look at md+ are completely unchanged.
          "max-md:top-auto max-md:bottom-0 max-md:left-0 max-md:right-0 max-md:translate-x-0 max-md:translate-y-0 max-md:max-w-none",
          "max-md:rounded-b-none max-md:rounded-t-2xl max-md:border-b-0",
          "max-md:data-[state=closed]:zoom-out-100 max-md:data-[state=open]:zoom-in-100",
          "max-md:data-[state=closed]:slide-out-to-bottom-16 max-md:data-[state=open]:slide-in-from-bottom-16",
          className
        )}
        {...props}
      >
        {children}
        {showCloseButton && (
          <DialogPrimitive.Close
            data-slot="dialog-close"
            className="ring-offset-background focus:ring-ring data-[state=open]:bg-accent data-[state=open]:text-muted-foreground absolute top-4 right-4 rounded-xs opacity-70 transition-opacity hover:opacity-100 focus:ring-2 focus:ring-offset-2 focus:outline-hidden disabled:pointer-events-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4"
          >
            <XIcon />
            <span className="sr-only">Close</span>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPortal>
  )
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn("flex flex-col gap-2 text-center sm:text-left", className)}
      {...props}
    />
  )
}

function DialogFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        "flex flex-col-reverse gap-2 sm:flex-row sm:justify-end",
        className
      )}
      {...props}
    />
  )
}

function DialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn("text-lg leading-none font-semibold", className)}
      {...props}
    />
  )
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn("text-muted-foreground text-sm", className)}
      {...props}
    />
  )
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
}
