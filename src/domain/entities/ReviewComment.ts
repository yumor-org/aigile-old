export interface ReviewComment {
  id: number;
  body: string;
  author: string;
  path: string;
  line: number | null;
  inReplyToId: number | null;
}
