// Candidate avatars without photos (no bucket yet): a coloured circle with
// the initials. Client-safe.

/** "حسین کاویانی" → "ح.ک"; one word gives one letter. */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return Array.from(parts[0])[0];
  return `${Array.from(parts[0])[0]}.${Array.from(parts[parts.length - 1])[0]}`;
}

// Mid-tone colours that all carry white text. Which one a candidate gets
// depends only on their name, so nobody is singled out by colour.
const AVATAR_COLORS = [
  "#0ea5e9",
  "#8b5cf6",
  "#ec4899",
  "#f59e0b",
  "#0d9488",
  "#64748b",
  "#6366f1",
  "#16a34a",
  "#e11d48",
  "#0891b2",
];

export function avatarColor(name: string): string {
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.codePointAt(0)!) >>> 0;
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}
