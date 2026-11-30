import type { VesselState } from "./navigation";

type Position = Pick<VesselState, "xNm" | "yNm">;
type Contact = Pick<VesselState, "id" | "xNm" | "yNm">;

export interface TargetObservation {
  id: string;
  initialRangeNm: number;
  currentRangeNm: number;
  minimumRangeNm: number;
  minimumAtSeconds: number;
}

function rangeTo(ownShip: Position, contact: Contact) {
  return Math.hypot(contact.xNm - ownShip.xNm, contact.yNm - ownShip.yNm);
}

export function createObservations(ownShip: Position, contacts: readonly Contact[]): TargetObservation[] {
  return contacts.map((contact) => {
    const rangeNm = rangeTo(ownShip, contact);
    return {
      id: contact.id,
      initialRangeNm: rangeNm,
      currentRangeNm: rangeNm,
      minimumRangeNm: rangeNm,
      minimumAtSeconds: 0,
    };
  });
}

// Scenario contacts retain their order and identity throughout a run.
export function observeRanges(
  observations: readonly TargetObservation[],
  ownShip: Position,
  contacts: readonly Contact[],
  elapsedSeconds: number,
): TargetObservation[] {
  return contacts.map((contact, index) => {
    const previous = observations[index];
    const currentRangeNm = rangeTo(ownShip, contact);
    if (currentRangeNm < previous.minimumRangeNm) {
      return { ...previous, currentRangeNm, minimumRangeNm: currentRangeNm, minimumAtSeconds: elapsedSeconds };
    }
    return { ...previous, currentRangeNm };
  });
}
