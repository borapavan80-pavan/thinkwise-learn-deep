import { cn } from "@/lib/utils";

export function ThinkWiseMark({ className }: { className?: string }) {
  return (
    <svg className={cn("size-9", className)} viewBox="0 0 40 40" fill="none" aria-hidden="true">
      <rect width="40" height="40" rx="12" className="fill-primary" />
      <path
        d="M12 13h6v6m10-6h-6v6M12 27h6v-6m10 6h-6v-6"
        className="stroke-primary-foreground"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="20" cy="20" r="2.5" className="fill-primary-foreground" />
    </svg>
  );
}
