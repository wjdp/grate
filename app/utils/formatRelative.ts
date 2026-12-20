export default function formatRelative(
  value: Date | string,
  now: Date = new Date(),
) {
  const minutes = Math.round(
    (now.getTime() - new Date(value).getTime()) / 60_000,
  );
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} minutes ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hours ago`;
  return `${Math.round(hours / 24)} days ago`;
}
