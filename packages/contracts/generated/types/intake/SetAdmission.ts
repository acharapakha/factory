/**
 * Choose whether ready tickets start by themselves, and how many may be open at once. A lower limit leaves existing work alone. A drain stays as it was.
 */
export interface SetAdmission {
  mode: "manual" | "auto";
  maxOpen: number;
}
