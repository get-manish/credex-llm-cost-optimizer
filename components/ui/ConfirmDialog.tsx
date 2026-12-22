"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";

export type ConfirmDialogState = {
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
};

export function ConfirmDialog({
  state,
  onClose,
}: {
  state: ConfirmDialogState | null;
  onClose: () => void;
}) {
  return (
    <Dialog.Root open={state !== null} onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[80] bg-slate-950/50 backdrop-blur-sm" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-[90] w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl focus:outline-none">
          <div className="flex items-start justify-between gap-4">
            <Dialog.Title className="text-base font-semibold text-slate-950">
              {state?.title ?? "Confirm"}
            </Dialog.Title>
            <Dialog.Close asChild>
              <button
                type="button"
                className="rounded-lg p-1 text-slate-600 transition hover:bg-slate-100 hover:text-slate-700"
                aria-label="Close dialog"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </Dialog.Close>
          </div>
          <Dialog.Description className="mt-2 text-sm leading-6 text-slate-600">
            {state?.description}
          </Dialog.Description>
          <div className="mt-6 flex justify-end gap-2.5">
            <Dialog.Close asChild>
              <button
                type="button"
                className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                {state?.cancelLabel ?? "Cancel"}
              </button>
            </Dialog.Close>
            <button
              type="button"
              autoFocus
              onClick={() => {
                state?.onConfirm();
                onClose();
              }}
              className={`rounded-xl px-4 py-2.5 text-sm font-semibold text-white transition ${
                state?.destructive
                  ? "bg-rose-600 hover:bg-rose-700"
                  : "bg-slate-950 hover:bg-emerald-800"
              }`}
            >
              {state?.confirmLabel ?? "Confirm"}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
