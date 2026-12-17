export type Role = "owner" | "viewer" | "contributor";
export type Room = { id: string; title: string; welcome: string };
export type Member = { room_id: string; email: string; role: Role };
export type Kind = "task" | "requirement" | "material" | "meeting";
export const categories = [
  "Standard",
  "Configuration",
  "Integration",
  "Not supported",
  "To confirm",
];
export const stages = ["Not demonstrated", "Demonstrated", "Buyer tested"];
export const topics = ["Demos", "Documents", "Assurance", "References"];
export type Data = {
  notes?: string; // material description, meeting notes
  topic?: string;
  url?: string; // material link or meeting recording
  file?: string;
  filename?: string;
  milestone?: string;
  date?: string; // due date or meeting YYYY-MM-DD
  owner?: string;
  next?: string; // tasks + requirements
  answer?: string;
  category?: string;
  stage?: string;
  materials?: string[]; // linked ids on requirement or meeting
};
export type Item = {
  id: string;
  room_id: string;
  title: string;
  kind: Kind;
  data: Data;
  done: boolean;
  published: boolean;
  archived: boolean;
  updated_at: string;
};
export const accept =
  ".pdf,.docx,.xlsx,.pptx,.csv,.txt,.png,.jpg,.jpeg,.mp4,.webm";
export function validFile(file: File) {
  return (
    file.size > 0 &&
    file.size <= 50 * 1024 * 1024 &&
    accept.split(",").some((ext) => file.name.toLowerCase().endsWith(ext))
  );
}
export function safeUrl(input?: string): string | undefined {
  if (!input || !/^https:\/\//i.test(input) || /[\s\\]/.test(input)) return;
  try {
    const u = new URL(input);
    if (!u.username && !u.password && !u.port) return u.href;
  } catch {}
}
export function loom(input?: string) {
  const link = safeUrl(input);
  const match = link?.match(
    /^https:\/\/(?:www\.)?loom\.com\/(?:share|embed)\/([a-f0-9]{32})\/?(?:[?#]|$)/i,
  );
  return match ? "https://www.loom.com/embed/" + match[1] : undefined;
}
