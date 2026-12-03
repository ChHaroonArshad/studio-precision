type InstallEvent = Event & { prompt: () => Promise<{ outcome: "accepted" | "dismissed" }> };

// Keep the install prompt in this document only. It carries no account or gym state.
let availablePrompt: InstallEvent | null = null;

export function trackInstallPrompt(event: Event) {
  event.preventDefault();
  availablePrompt = event as InstallEvent;
  window.dispatchEvent(new Event("studio-install-available"));
}

export function hasInstallPrompt() {
  return Boolean(availablePrompt);
}

export function takeInstallPrompt() {
  const result = availablePrompt;
  availablePrompt = null;
  return result;
}
