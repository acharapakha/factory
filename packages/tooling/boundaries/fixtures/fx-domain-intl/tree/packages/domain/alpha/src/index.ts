export function today(): string {
  return new Intl.DateTimeFormat().format();
}
