/**
 * What happens to a delivery whose addressee is dead: redirect to the role's eligible successor, hold it, or bounce it to the sender. A stopped addressee is held.
 */
export type RedirectDisposition = "role" | "hold" | "bounce";
