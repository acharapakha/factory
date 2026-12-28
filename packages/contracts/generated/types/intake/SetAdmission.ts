/**
 * Choose whether ready tickets start by themselves, and how many may take a place at once. A ticket that waits for people outside takes none. A lower limit leaves existing work alone. A drain stays as it was.
 */
export interface SetAdmission {
  mode: "manual" | "auto";
  maxOpen: number;
}
