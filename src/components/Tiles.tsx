/** The four answer colours and shapes, used on the big screen and on phones. */
export const TILE_STYLES = [
  { name: "Ster", bg: "bg-[#b3263a]", ring: "ring-[#d9455a]", hex: "#b3263a" },
  { name: "Ruit", bg: "bg-[#1d6a50]", ring: "ring-[#3fa37f]", hex: "#1d6a50" },
  { name: "Bal", bg: "bg-[#b8892f]", ring: "ring-[#f1d78f]", hex: "#b8892f" },
  { name: "Boom", bg: "bg-[#2a5f95]", ring: "ring-[#8fc3e8]", hex: "#2a5f95" },
] as const;

export function TileShape({ index, className = "h-7 w-7" }: { index: number; className?: string }) {
  const common = { className, viewBox: "0 0 24 24", "aria-hidden": true } as const;
  switch (index) {
    case 0:
      return (
        <svg {...common}>
          <path d="M12 2l2.9 6.6 7.1.6-5.4 4.7 1.6 7.1L12 17.3 5.8 21l1.6-7.1L2 9.2l7.1-.6z" fill="white" />
        </svg>
      );
    case 1:
      return (
        <svg {...common}>
          <path d="M12 2l9 10-9 10-9-10z" fill="white" />
        </svg>
      );
    case 2:
      return (
        <svg {...common}>
          <rect x="10" y="1.5" width="4" height="3" rx="1" fill="white" />
          <circle cx="12" cy="13.5" r="8.5" fill="white" />
        </svg>
      );
    default:
      return (
        <svg {...common}>
          <path d="M12 2l6 8h-3l5 7h-6v4h-4v-4H4l5-7H6z" fill="white" />
        </svg>
      );
  }
}
