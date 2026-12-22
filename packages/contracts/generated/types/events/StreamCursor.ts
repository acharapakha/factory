/**
 * An opaque position in the committed event feed, sent as the SSE id and resumed with Last-Event-ID. The server binds it to project, filter, representation and permitted scope; a client never parses it. An expired cursor is answered with cursor_expired and a fresh snapshot.
 */
export type StreamCursor = string;
