"use client";
// Back to the page the guest was on (./page) — or the dashboard, when this page was opened on its own.
export function BackButton({ className }: { className?: string }) {
  return (
    <button type="button" className={className} onClick={() => (window.history.length > 1 ? window.history.back() : window.location.assign("/dashboard"))} data-demo-back>
      Back to where I was
    </button>
  );
}
