"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { Menu, X } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useState } from "react";

import { SidebarContent } from "@/components/layout/sidebar-content";
import { Button } from "@/components/ui/button";
import { studioEase, studioMotion } from "@/lib/motion";

export function MobileNavigation() {
  const [open, setOpen] = useState(false);
  const prefersReducedMotion = useReducedMotion();

  return (
    <Dialog.Root onOpenChange={setOpen} open={open}>
      <Dialog.Trigger asChild>
        <Button aria-label="Open navigation" className="lg:hidden" type="button" variant="icon">
          <Menu aria-hidden="true" />
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal forceMount>
        <AnimatePresence>
          {open ? (
            <>
              <Dialog.Overlay asChild forceMount>
                <motion.div
                  className="fixed inset-0 z-40 bg-foreground/30 backdrop-blur-[2px]"
                  exit={{ opacity: 0 }}
                  initial={prefersReducedMotion ? false : { opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ duration: studioMotion.control, ease: studioEase }}
                />
              </Dialog.Overlay>
              <Dialog.Content asChild forceMount>
                <motion.div
                  animate={{ opacity: 1, x: 0 }}
                  className="fixed inset-y-0 left-0 z-50 w-[min(88vw,18rem)] border-r border-border bg-[#ece8de] shadow-lifted focus:outline-none"
                  exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0.7, x: "-100%" }}
                  initial={prefersReducedMotion ? false : { opacity: 0.7, x: "-100%" }}
                  transition={{ duration: studioMotion.control, ease: studioEase }}
                >
                  <Dialog.Title className="sr-only">Main navigation</Dialog.Title>
                  <Dialog.Description className="sr-only">
                    Navigate the Gym Admin workspace.
                  </Dialog.Description>
                  <Dialog.Close asChild>
                    <Button
                      aria-label="Close navigation"
                      className="absolute right-3 top-5 z-10"
                      type="button"
                      variant="icon"
                    >
                      <X aria-hidden="true" />
                    </Button>
                  </Dialog.Close>
                  <SidebarContent />
                </motion.div>
              </Dialog.Content>
            </>
          ) : null}
        </AnimatePresence>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
