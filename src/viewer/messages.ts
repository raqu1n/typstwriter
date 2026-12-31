export type PreviewMessage =
    | { kind: 'pdf'; key: string; bytes: Uint8Array; titles: string[]; heading?: number }
    | { kind: 'markdown'; html: string }
    | { kind: 'jump'; heading: number }
    | { kind: 'status'; text: string };
