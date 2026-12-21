import { avatarColor, initials } from "@/lib/election/initials";

/** A circle with the person's initials. Candidates have no photo until a
 *  storage bucket is set up (docs/election/README.md, "File uploads"). */
export default function CandidateAvatar({
  name,
  size = 48,
}: {
  name: string;
  size?: number;
}) {
  return (
    <span
      aria-hidden
      className="flex shrink-0 items-center justify-center rounded-full font-bold text-white"
      style={{
        width: size,
        height: size,
        background: avatarColor(name),
        fontSize: size / 2.8,
      }}
    >
      {initials(name)}
    </span>
  );
}
