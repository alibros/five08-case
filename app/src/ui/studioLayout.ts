// Where the studio's walls and window are, shared by the room and the lighting that matches it.
// The scene's frame: the case centred on the origin, the desk top at y = 0, x across, z towards
// the viewer (the back of the room).
import * as THREE from 'three';

/** The room's inside. `back` is the wall behind the desk; `front` the one behind the viewer. */
export interface RoomBox {
  floor: number;
  ceiling: number;
  left: number;
  right: number;
  back: number;
  front: number;
}

/**
 * How far the camera can back off from the case in the room, mm: enough to see the case with some
 * of the room round it, and for the default framing even on a narrow phone screen. The room is laid
 * out round this, so the camera can circle the case at any zoom without meeting a wall, and never
 * has to move in.
 */
export const roomReach = (size: number) => size * 4.4;

/**
 * How far in front of each wall the camera stays, mm: clear of what hangs on it (the slats, neon
 * and cables on the wall behind the desk stand out about 70 mm).
 */
export const WALL_INSET = { back: 160, front: 120, left: 120, right: 120, ceiling: 60 };

/**
 * The room for a desk `deskHeight` tall and `deskWidth` wide, holding a case (centred on the
 * origin) whose largest side is `size`. Each wall is just beyond the camera's reach, so the desk
 * stands as close to the wall behind it as orbiting allows.
 */
export function roomFor(deskHeight: number, deskWidth: number, size: number): RoomBox {
  const reach = roomReach(size);
  const half = Math.max(2300, deskWidth / 2 + 1300, reach + WALL_INSET.left);
  return {
    floor: -deskHeight,
    ceiling: Math.max(2650 - deskHeight, reach + WALL_INSET.ceiling + 200),
    left: -half,
    right: half,
    // Never closer than this, so the corners either side keep room for the keyboards and the shelf.
    back: -Math.max(reach + WALL_INSET.back, 2050),
    front: Math.max(2800, reach + 450),
  };
}

/** Where the window is (its centre): in the left wall, level with the desk. */
export function windowCentre(room: RoomBox) {
  return new THREE.Vector3(room.left, room.floor + 1600, 250);
}
