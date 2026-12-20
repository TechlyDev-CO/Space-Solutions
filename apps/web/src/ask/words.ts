/** "pieces.add" reads as "add pieces". */
export function plainCommand(name: string): string {
  return name.split(".").reverse().join(" ").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
}

/** The arguments of a change, in words. */
export function argsInWords(args: Record<string, unknown>): string {
  const words = Object.entries(args)
    .filter(([key]) => key !== "approved" && key !== "who")
    .map(([key, value]) => `${key.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase()}: ${typeof value === "string" ? value : JSON.stringify(value)}`)
    .join(", ");
  const text = words || "No details.";
  return text.length > 400 ? `${text.slice(0, 400)}…` : text;
}
