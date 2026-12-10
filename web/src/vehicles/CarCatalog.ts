export type CarLoadTier = 'initial' | 'background' | 'ondemand';

export interface CarCatalogEntry {
  id: string;
  name: string;
  category: 'Sports' | 'Supercar' | 'Muscle' | 'Police' | 'SUV' | 'Classic';
  url: string;
  sizeMb: number;
  targetLength: number;
  facingRotationY: number;
  mass: number;
  engineForce: number;
  topSpeedKmh: number;
  paintColor?: number;
  tier: CarLoadTier;
  flightCapable?: boolean;
}

/**
 * All 9 drivable vehicles imported from /Cars/*.glb and /assets/models/ferrari.glb.
 */
export const CAR_CATALOG: readonly CarCatalogEntry[] = [
  {
    id: 'vice_cheetah',
    name: 'Vice Cheetah (Ferrari)',
    category: 'Sports',
    url: '/assets/models/ferrari.glb',
    sizeMb: 1.6,
    targetLength: 4.0,
    facingRotationY: Math.PI,
    mass: 1250,
    engineForce: 3800,
    topSpeedKmh: 175,
    paintColor: 0xff2a85,
    tier: 'initial',
  },
  {
    id: 'lspd_interceptor',
    name: 'LSPD Police Interceptor',
    category: 'Police',
    url: '/Cars/lspd_police_interceptor.glb',
    sizeMb: 1.4,
    targetLength: 4.85,
    facingRotationY: 0,
    mass: 1650,
    engineForce: 4300,
    topSpeedKmh: 168,
    tier: 'initial',
  },
  {
    id: 'entity_xf',
    name: 'Entity XF Supercar',
    category: 'Supercar',
    url: '/Cars/entinity_xf.glb',
    sizeMb: 1.8,
    targetLength: 4.45,
    facingRotationY: 0,
    mass: 1180,
    engineForce: 4500,
    topSpeedKmh: 195,
    tier: 'initial',
  },
  {
    id: 'gallivanter_baller',
    name: 'Gallivanter Baller SUV',
    category: 'SUV',
    url: '/Cars/gallivanter_baller.glb',
    sizeMb: 1.2,
    targetLength: 4.85,
    facingRotationY: 0,
    mass: 2100,
    engineForce: 4800,
    topSpeedKmh: 145,
    tier: 'initial',
  },
  {
    id: 'pontiac_gto_1965',
    name: '1965 Pontiac GTO',
    category: 'Muscle',
    url: '/Cars/1965_pontiac_gto.glb',
    sizeMb: 6.7,
    targetLength: 4.75,
    facingRotationY: 0,
    mass: 1580,
    engineForce: 4100,
    topSpeedKmh: 160,
    tier: 'ondemand',
  },
  {
    id: 'audi_90_imsa',
    name: '1989 Audi 90 Quattro IMSA',
    category: 'Sports',
    url: '/Cars/1989_audi_90_quattro_imsa_gto.glb',
    sizeMb: 14.8,
    targetLength: 4.65,
    facingRotationY: 0,
    mass: 1320,
    engineForce: 4400,
    topSpeedKmh: 185,
    tier: 'ondemand',
  },
  {
    id: 'delorean_bttf',
    name: '1985 DeLorean Time Machine',
    category: 'Classic',
    url: '/Cars/1985_delorean_dmc-12_time_machine_bttf.glb',
    sizeMb: 27.9,
    targetLength: 4.55,
    facingRotationY: 0,
    mass: 1420,
    engineForce: 4000,
    topSpeedKmh: 165,
    tier: 'ondemand',
    flightCapable: true,
  },
  {
    id: 'plymouth_superbird',
    name: '1970 Plymouth Superbird',
    category: 'Muscle',
    url: '/Cars/plymouth_super_bird.glb',
    sizeMb: 82.3,
    targetLength: 5.1,
    facingRotationY: 0,
    mass: 1720,
    engineForce: 4700,
    topSpeedKmh: 178,
    tier: 'ondemand',
  },
  {
    id: 'ferrari_daytona_sp3',
    name: 'Ferrari Daytona SP3',
    category: 'Supercar',
    url: '/Cars/ferrari_daytona_sp3.glb',
    sizeMb: 169.2,
    targetLength: 4.65,
    facingRotationY: Math.PI,
    mass: 1480,
    engineForce: 4900,
    topSpeedKmh: 205,
    tier: 'ondemand',
  },
] as const;

export function getCarCatalogEntry(id: string): CarCatalogEntry | undefined {
  return CAR_CATALOG.find((c) => c.id === id);
}
