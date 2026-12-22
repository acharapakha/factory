/**
 * The state of a logical turn, exactly the states of the logical_turn machine. reserved moves to committed only in the fenced turn commit and to abandoned only before the next reservation; committed and abandoned are final.
 */
export type TurnState = "reserved" | "committed" | "abandoned";
