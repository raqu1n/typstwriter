export type PreviewMessage =
    | { kind: 'pdf'; key: string; bytes: Uint8Array; titles: string[]; heading?: number }
    | { kind: 'jump'; heading: number }
    | { kind: 'status'; text: string };
