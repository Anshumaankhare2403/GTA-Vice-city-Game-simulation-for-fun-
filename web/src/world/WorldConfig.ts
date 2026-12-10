export type DistrictId = 'ocean_beach' | 'downtown' | 'industrial_harbor' | 'bridges';

export interface Bounds2D {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface DistrictDescriptor {
  id: DistrictId;
  name: string;
  bounds: Bounds2D;
  streamingPriority: number;
}

/**
 * Canonical coordinate system and layout specification for Vice City 3D.
 * +X = East (toward Ocean Beach & Atlantic Ocean)
 * -X = West (Downtown & Industrial Harbor mainland)
 * +Y = Up
 * -Z = North, +Z = South
 */
export const WORLD_CONFIG = {
  waterLevel: -0.45,
  seabedLevel: -2.4,
  sidewalkHeight: 0.18,
  roadWidthPrimary: 16,
  roadWidthSecondary: 12,

  playerSpawn: { x: 356, y: 1.2, z: 18 },

  districts: {
    ocean_beach: {
      id: 'ocean_beach',
      name: 'Ocean Beach',
      // 500 x 500 island district (land X: 100..465, coastal water X: 465..600)
      bounds: { minX: 100, maxX: 600, minZ: -250, maxZ: 250 },
      streamingPriority: 1,
    },
    downtown: {
      id: 'downtown',
      name: 'Downtown',
      // 600 x 600 mainland district
      bounds: { minX: -640, maxX: -40, minZ: -400, maxZ: 200 },
      streamingPriority: 2,
    },
    industrial_harbor: {
      id: 'industrial_harbor',
      name: 'Industrial & Harbor',
      // 400 x 400 mainland + docks district
      bounds: { minX: -440, maxX: -40, minZ: 200, maxZ: 600 },
      streamingPriority: 3,
    },
    bridges: {
      id: 'bridges',
      name: 'Vice Bay Causeways',
      bounds: { minX: -70, maxX: 130, minZ: -200, maxZ: 220 },
      streamingPriority: 1,
    },
  } satisfies Record<DistrictId, DistrictDescriptor>,

  oceanBeach: {
    islandMinX: 100,
    islandMaxX: 460,
    islandMinZ: -250,
    islandMaxZ: 250,
    shorelineX: 458,
    sandMinX: 392,
    boardwalkX: 384,
    oceanDriveX: 358,
    washingtonAveX: 256,
    bayfrontAveX: 152,
  },

  bridges: {
    northBridgeZ: -120,
    southBridgeZ: 160,
    westAnchorX: -42,
    eastAnchorX: 102,
    deckHeight: 7.5,
    width: 16,
  },

  palette: {
    pastelPink: 0xff8fb8,
    pastelCyan: 0x6ef3f7,
    pastelCream: 0xfff0d4,
    pastelOrange: 0xffb370,
    pastelMint: 0x9ef0d6,
    pastelLavender: 0xd5b8ff,
    neonPink: 0xff3ea5,
    neonCyan: 0x00f5ff,
    neonGold: 0xffc857,
    asphalt: 0x262834,
    sidewalk: 0xd9cfc2,
    sand: 0xead09c,
    boardwalkWood: 0x8e5c3e,
    industrialConcrete: 0x626775,
    harborRust: 0x9b4d38,
  },
} as const;
