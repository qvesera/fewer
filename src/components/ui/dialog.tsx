"use client"

import * as React from "react"
import * as DialogPrimitive from "@radix-ui/react-dialog"
import { GripHorizontal, Layers, Minus, XIcon } from "lucide-react"

import { cn } from "@/lib/utils"
import { useDarkBackground } from "@/hooks/use-dark-background"
import type { DockEdge } from "@/lib/fewer/themeEditor"
import { clampDockRaw, snapDockPosition } from "@/lib/fewer/themeEditor"
import { clampDialogOffset, DIALOG_EDGE } from "@/lib/fewer/dialogDrag"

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
        "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 fixed inset-0 z-50 bg-black/50",
        className
      )}
      {...props}
    />
  )
}

/* -------------------------------------------------------------------------- */
/*  Minimize state shared between the Dialog wrapper and its DialogContent.   */
/*  minimize = close (open=false) + remember, so any later open transition    */
/*  (toolbar button, pill click) is a real false->true that clears minimized. */
/* -------------------------------------------------------------------------- */

interface DialogMinimizeMeta {
  title: string
  icon?: React.ReactNode
}

const DialogMinimizeContext = React.createContext<{
  minimized: boolean
  meta: DialogMinimizeMeta
  minimize: (meta?: DialogMinimizeMeta) => void
  restore: () => void
} | null>(null)

function Dialog({
  open,
  onOpenChange,
  children,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Root>) {
  const [minimized, setMinimized] = React.useState(false)
  const [meta, setMeta] = React.useState<DialogMinimizeMeta>({ title: "Dialog" })

  const minimize = React.useCallback(
    (next?: DialogMinimizeMeta) => {
      if (next) setMeta(next)
      setMinimized(true)
      onOpenChange?.(false)
    },
    [onOpenChange],
  )

  const restore = React.useCallback(() => {
    setMinimized(false)
    onOpenChange?.(true)
  }, [onOpenChange])

  // Any genuine open transition (toolbar button, DialogTrigger) un-minimizes.
  React.useEffect(() => {
    if (open) setMinimized(false)
  }, [open])

  return (
    <DialogMinimizeContext.Provider value={{ minimized, meta, minimize, restore }}>
      <DialogPrimitive.Root data-slot="dialog" open={open} onOpenChange={onOpenChange} {...props}>
        {children}
        {minimized && (
          <DialogPortal forceMount>
            <MinimizedDialogPill icon={meta.icon} label={meta.title} onRestore={restore} />
          </DialogPortal>
        )}
      </DialogPrimitive.Root>
    </DialogMinimizeContext.Provider>
  )
}


/* -------------------------------------------------------------------------- */
/*  Drag support                                                              */
/* -------------------------------------------------------------------------- */

/** Provides the drag-start callback from DialogContent to its DialogDragHandle. */
const DragHandleContext = React.createContext<
  ((e: React.PointerEvent) => void) | null
>(null)

/**
 * Pointer-based dialog dragging. Attach `ref` to the positioned element and
 * `onDragStart` to a handle inside it; apply `offset` as an inline `transform`
 * (composes with Tailwind's `translate`-based centering). Offset is clamped so
 * at least ~48px of the dialog stays inside the viewport.
 */
function useDialogDrag() {
  const ref = React.useRef<HTMLDivElement | null>(null)
  const offsetRef = React.useRef({ x: 0, y: 0 })
  const [offset, setOffset] = React.useState<{ x: number; y: number } | null>(
    null
  )

  const onDragStart = React.useCallback((e: React.PointerEvent) => {
    if (e.button !== 0 || !ref.current) return
    e.preventDefault()
    const rect = ref.current.getBoundingClientRect()
    const sx = e.clientX
    const sy = e.clientY
    const ox = offsetRef.current.x
    const oy = offsetRef.current.y
    const EDGE = DIALOG_EDGE
    const onMove = (ev: PointerEvent) => {
      const next = {
        x: Math.min(
          Math.max(ox + ev.clientX - sx, EDGE - rect.right),
          window.innerWidth - EDGE - rect.left
        ),
        y: Math.min(
          Math.max(oy + ev.clientY - sy, EDGE - rect.bottom),
          window.innerHeight - EDGE - rect.top
        ),
      }
      offsetRef.current = next
      setOffset(next)
    }
    const onUp = () => {
      window.removeEventListener("pointermove", onMove)
      window.removeEventListener("pointerup", onUp)
    }
    window.addEventListener("pointermove", onMove)
    window.addEventListener("pointerup", onUp)
  }, [])

  // A drag clamps once, against the rect it started from; shrink the window
  // afterwards and the card can be left with nothing on screen. Re-clamp on
  // resize (rotating a phone does the same through the viewport size).
  React.useEffect(() => {
    const onResize = () => {
      if (!ref.current) return
      const current = offsetRef.current
      const rect = ref.current.getBoundingClientRect()
      const next = clampDialogOffset(current, rect, {
        width: window.innerWidth,
        height: window.innerHeight,
      })
      if (next.x === Math.round(current.x) && next.y === Math.round(current.y)) return
      offsetRef.current = next
      setOffset(next)
    }
    window.addEventListener("resize", onResize)
    return () => window.removeEventListener("resize", onResize)
  }, [])

  const resetOffset = React.useCallback(() => {
    offsetRef.current = { x: 0, y: 0 }
    setOffset(null)
  }, [])

  return { ref, offset, onDragStart, resetOffset }
}

/** Grip icon that drags its dialog. Renders nothing outside a DialogContent. */
function DialogDragHandle({ className }: { className?: string }) {
  const onDragStart = React.useContext(DragHandleContext)
  if (!onDragStart) return null
  return (
      <button
      type="button"
      aria-label="Drag dialog to move it"
      title="Drag to move"
      onPointerDown={onDragStart}
      className={cn(
        "inline-flex shrink-0 cursor-grab touch-none items-center justify-center rounded text-muted-foreground/40 transition-colors hover:text-muted-foreground active:cursor-grabbing",
        className
      )}
    >
      <GripHorizontal className="size-4" />
    </button>
  )
}


/* -------------------------------------------------------------------------- */
/*  Minimized dock pill                                                       */
/* -------------------------------------------------------------------------- */

function getCanvasBounds() {
  return { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight }
}

// ---- Dock-pill slot registry -----------------------------------------------
// Pills would otherwise stack on top of each other. Each pill claims a slot
// along its edge; slots tile with a step >= the max pill size so two pills can
// never overlap. On drop we resolve to the nearest *free* slot (searching
// outward from the drop point), so even manual drags can’t produce overlap.
// Pills on different edges can’t collide, so occupancy is tracked per edge.
const PAD = 12
const H_STEP = 130 // tile step along horizontal edges (bottom/top)
const V_STEP = 170 // tile step along vertical edges (left/right)

const edgeSlots: Record<DockEdge, Set<number>> = {
  top: new Set(),
  bottom: new Set(),
  left: new Set(),
  right: new Set(),
}
const pillSlot = new Map<number, { edge: DockEdge; index: number }>()
let nextPillId = 0

function slotIndexForEdge(edge: DockEdge, x: number, y: number): number {
  const raw = edge === "top" || edge === "bottom"
    ? Math.round((x - PAD) / H_STEP)
    : Math.round((y - PAD) / V_STEP)
  return Math.max(0, raw)
}

function slotPositionForEdge(
  edge: DockEdge,
  index: number,
  b: ReturnType<typeof getCanvasBounds>,
): { x: number; y: number } {
  if (edge === "bottom") return { x: PAD + index * H_STEP, y: b.height - PAD - 30 }
  if (edge === "top") return { x: PAD + index * H_STEP, y: PAD }
  if (edge === "left") return { x: PAD, y: PAD + index * V_STEP }
  return { x: b.width - PAD - 26, y: PAD + index * V_STEP }
}

function claimEdgeSlot(edge: DockEdge, preferred: number): number {
  const taken = edgeSlots[edge]
  if (!taken.has(preferred)) {
    taken.add(preferred)
    return preferred
  }
  for (let d = 1; d < 200; d++) {
    if (preferred - d >= 0 && !taken.has(preferred - d)) {
      taken.add(preferred - d)
      return preferred - d
    }
    if (!taken.has(preferred + d)) {
      taken.add(preferred + d)
      return preferred + d
    }
  }
  return preferred
}

function freeEdgeSlot(edge: DockEdge, index: number) {
  edgeSlots[edge]?.delete(index)
}

/** Small docked pill shown when a dialog is minimized. Draggable, snaps to
 *  the nearest screen edge, click (without drag) restores the dialog. */
function MinimizedDialogPill({
  icon,
  label,
  onRestore,
}: {
  icon?: React.ReactNode
  label: string
  onRestore: () => void
}) {
  const [dockPosition, setDockPosition] = React.useState({ x: 0, y: 0 })
  const [dockEdge, setDockEdge] = React.useState<DockEdge>("bottom")
  const [isDragging, setIsDragging] = React.useState(false)
  const movedRef = React.useRef(false)
  const startRef = React.useRef({ x: 0, y: 0, posX: 0, posY: 0 })
  const posRef = React.useRef({ x: 0, y: 0 })

  const pillId = React.useRef<number | null>(null)
  if (pillId.current === null) pillId.current = nextPillId++
  const slotRef = React.useRef<{ edge: DockEdge; index: number } | null>(null)

  React.useEffect(() => {
    const b = getCanvasBounds()
    const edge: DockEdge = "bottom"
    const index = claimEdgeSlot(edge, 0)
    slotRef.current = { edge, index }
    const pos = slotPositionForEdge(edge, index, b)
    posRef.current = pos
    setDockPosition(pos)
    setDockEdge(edge)
    return () => {
      const s = slotRef.current
      if (s) freeEdgeSlot(s.edge, s.index)
    }
  }, [])

  const handlePointerDown = React.useCallback((e: React.PointerEvent) => {
    e.stopPropagation()
    movedRef.current = false
    setIsDragging(true)
    startRef.current = {
      x: e.clientX,
      y: e.clientY,
      posX: posRef.current.x,
      posY: posRef.current.y,
    }
    e.preventDefault()
  }, [])

  React.useEffect(() => {
    if (!isDragging) return
    const onMove = (e: PointerEvent) => {
      movedRef.current = true
      const nx = startRef.current.posX + (e.clientX - startRef.current.x)
      const ny = startRef.current.posY + (e.clientY - startRef.current.y)
      const clamped = clampDockRaw(nx, ny, getCanvasBounds())
      posRef.current = clamped
      setDockPosition(clamped)
    }
    const onUp = () => {
      setIsDragging(false)
      if (!movedRef.current) {
        onRestore()
        return
      }
      const b = getCanvasBounds()
      const snapped = snapDockPosition(posRef.current.x, posRef.current.y, b)
      // Free the old slot, then claim the nearest free slot along the edge
      // we dropped onto so two pills can never occupy the same position.
      const prev = slotRef.current
      if (prev) freeEdgeSlot(prev.edge, prev.index)
      const preferred = slotIndexForEdge(snapped.edge, snapped.x, snapped.y)
      const index = claimEdgeSlot(snapped.edge, preferred)
      slotRef.current = { edge: snapped.edge, index }
      const pos = slotPositionForEdge(snapped.edge, index, b)
      posRef.current = pos
      setDockPosition(pos)
      setDockEdge(snapped.edge)
    }
    window.addEventListener("pointermove", onMove)
    window.addEventListener("pointerup", onUp)
    window.addEventListener("pointercancel", onUp)
    return () => {
      window.removeEventListener("pointermove", onMove)
      window.removeEventListener("pointerup", onUp)
      window.removeEventListener("pointercancel", onUp)
    }
  }, [isDragging, onRestore])

  const isVertical = dockEdge === "left" || dockEdge === "right"
  const darkCard = !useDarkBackground()

  return (
    <div
      className={cn(
        "fixed z-50 flex rounded-xl border backdrop-blur-xl shadow-lg select-none hover:shadow-xl",
        darkCard
          ? "border-zinc-700/60 bg-zinc-950/95 text-zinc-100"
          : "border-zinc-200/60 bg-white/95 text-zinc-900",
        isVertical ? "flex-col items-center gap-1" : "flex-row items-center gap-2"
      )}
      style={{
        left: dockPosition.x,
        top: dockPosition.y,
        padding: isVertical ? "10px 6px" : "8px 14px",
        cursor: isDragging ? "grabbing" : "grab",
        touchAction: "none",
        transition: isDragging
          ? "box-shadow 150ms ease"
          : "left 300ms cubic-bezier(0.34,1.56,0.64,1), top 300ms cubic-bezier(0.34,1.56,0.64,1), box-shadow 150ms ease",
      }}
      onPointerDown={handlePointerDown}
      title="Drag to snap · Click to restore"
    >
      <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center text-current/60">
        {icon ?? <Layers className="h-3.5 w-3.5" />}
      </span>
      <span
        className={cn(
          "text-2xs font-medium text-current/80",
          isVertical ? "writing-vertical" : ""
        )}
        style={isVertical ? { writingMode: "vertical-rl", textOrientation: "mixed" } : undefined}
      >
        {label}
      </span>
    </div>
  )
}

function DialogContent({
  className,
  children,
  style,
  showCloseButton = true,
  minimizable = true,
  minimizeCloses = true,
  movable = true,
  dialogTitle,
  dialogIcon,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  showCloseButton?: boolean
  minimizable?: boolean
  /** When true (default), minimize closes the dialog so a later open transition
   *  (toolbar button) restores it. False keeps the dialog open and shows a local
   *  pill, for conditionally-mounted dialogs whose onClose would unmount them. */
  minimizeCloses?: boolean
  /** When false, no drag handle. A launcher (the command palette) is not a
   *  workspace window: its corner stays free for content (T-341). */
  movable?: boolean
  /** Label for the minimized pill and the drag handle. Required: a dialog with
   *  no name would minimize to a pill reading "Dialog" (T-433). */
  dialogTitle: string
  dialogIcon?: React.ReactNode
}) {
  const { ref, offset, onDragStart } = useDialogDrag()
  const minimize = React.useContext(DialogMinimizeContext)
  const [localMinimized, setLocalMinimized] = React.useState(false)

  const handleMinimize = React.useCallback(() => {
    const el = document.activeElement as HTMLElement | null
    if (el && el !== document.body) el.blur()
    // Controlled dialogs: close + let the wrapper remember (enables open-button restore).
    if (minimizeCloses && minimize) {
      minimize.minimize({ title: dialogTitle, icon: dialogIcon })
      return
    }
    // Conditionally-mounted / unwrapped dialogs: keep open, show a local pill.
    setLocalMinimized(true)
  }, [minimize, minimizeCloses, dialogTitle, dialogIcon])

  // Local pill for the non-closing case (conditionally-mounted dialogs).
  if (localMinimized) {
    return (
      <DialogPortal data-slot="dialog-portal">
        <MinimizedDialogPill
          icon={dialogIcon}
          label={dialogTitle}
          onRestore={() => setLocalMinimized(false)}
        />
      </DialogPortal>
    )
  }

  const resolvedStyle = offset
    ? { ...style, transform: `translate(${offset.x}px, ${offset.y}px)` }
    : style

  return (
    <DialogPortal data-slot="dialog-portal">
      <DialogOverlay />
      <DialogPrimitive.Content
        ref={ref}
        data-slot="dialog-content"
        style={resolvedStyle}
        className={cn(
          "bg-background data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 fixed top-[50%] left-[50%] z-50 grid w-full max-w-[calc(100%-2rem)] translate-x-[-50%] translate-y-[-50%] gap-4 rounded-2xl border p-4 sm:p-6 shadow-lg duration-200 sm:max-w-lg max-h-[85dvh] overflow-y-auto",
          className
        )}
        {...props}
      >
        <DragHandleContext.Provider value={onDragStart}>
          {children}
          {(movable || minimizable || showCloseButton) && (
          <div className="absolute top-4 right-4 z-10 flex items-center gap-1">
            {movable && <DialogDragHandle className="p-2.5 min-hit" />}
          {minimizable && (
            <button
              type="button"
              aria-label="Minimize dialog"
              title="Minimize"
              onClick={handleMinimize}
              className="ring-offset-background focus:ring-ring data-[state=open]:bg-accent data-[state=open]:text-muted-foreground rounded-xs p-2.5 min-hit opacity-70 transition-opacity hover:opacity-100 focus:ring-2 focus:ring-offset-2 focus:outline-hidden disabled:pointer-events-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4"
            >
              <Minus className="size-4" />
            </button>
          )}
          {showCloseButton && (
            <DialogPrimitive.Close
              data-slot="dialog-close"
              className="ring-offset-background focus:ring-ring data-[state=open]:bg-accent data-[state=open]:text-muted-foreground rounded-xs p-2.5 min-hit opacity-70 transition-opacity hover:opacity-100 focus:ring-2 focus:ring-offset-2 focus:outline-hidden disabled:pointer-events-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4"
            >
              <XIcon />
              <span className="sr-only">Close</span>
            </DialogPrimitive.Close>
          )}
          </div>
          )}
        </DragHandleContext.Provider>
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

/**
 * The scrolling middle of a dialog. A dialog that keeps its header and footer
 * fixed passes `overflow-hidden flex flex-col p-0` to DialogContent and wraps
 * its content in this, so the body is the only thing that scrolls (T-434).
 * Dialogs that do not opt in keep the shell's own scroller.
 */
function DialogBody({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-body"
      className={cn("min-h-0 flex-1 overflow-y-auto px-6 py-4", className)}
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
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogDragHandle,
  DialogFooter,
  MinimizedDialogPill,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
  useDialogDrag,
}
