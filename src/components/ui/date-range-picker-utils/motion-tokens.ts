export const motionTokens = {
  blur: {
    subtle: 4,
    soft: 8,
  },
  ease: {
    enter: [0.22, 1, 0.36, 1] as const,
    standard: [0.4, 0, 0.2, 1] as const,
  },
  spring: {
    morph: {
      type: "spring" as const,
      stiffness: 420,
      damping: 32,
      mass: 1,
    },
  },
} as const;

