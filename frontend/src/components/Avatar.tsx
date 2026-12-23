export function Avatar({ name, color }: { name: string; color: string }) {
  return (
    <span
      aria-hidden
      className="grid size-7 shrink-0 place-items-center rounded-full text-xs font-semibold text-white uppercase"
      style={{ backgroundColor: color }}
    >
      {[...name][0]}
    </span>
  )
}
