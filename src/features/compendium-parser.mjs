/**
 * mythcraft-essence-sheet | src/features/compendium-parser.mjs
 *
 * Compendium Discovery, Intelligent Text Parsing, Prerequisite Validation,
 * and Talent Tree Builder for Character Creation and Level-Up Progression.
 */

import {
  CANONICAL_TALENTS,
  CANONICAL_TRACK_PARENTS,
  NORMALIZED_CANONICAL_TALENTS,
  SUBCLASS_TO_CLASS,
  DISCIPLINE_TO_MAGIC,
  SUBTRACK_TO_SPEC,
  normalizeTalentName,
  isDisallowedTalentItem,
  resolveTalentTrackInfo,
  extractTalentStructuredTags,
  parseExplicitItemTags,
} from "./talent-canonical-map.mjs";
import { resolveItemIcon } from "./equipment-icons.mjs";
import {
  getTalentLibraryEntry,
  getTalentPrerequisiteRules,
  getTalentGrantsAndPicks,
  getTalentActiveEffectsData,
} from "../data/talent-library.mjs";

export {
  parseExplicitItemTags,
  getTalentLibraryEntry,
  getTalentPrerequisiteRules,
  getTalentGrantsAndPicks,
  getTalentActiveEffectsData,
};

/**
 * Recognized compendium titles and package IDs for official MythCraft content.
 */
export const OFFICIAL_PACK_NAMES = {
  lineages: ["lineages", "chapter-1-lineages", "lineage"],
  bops: ["bops", "bop", "chapter-2-bops", "backgrounds-and-professions", "backgrounds", "professions", "background", "profession"],
  classes: ["classes", "chapter-3-classes", "class-talents", "class"],
  magic: ["magic-talents", "chapter-4-magic", "magic"],
  spells: ["spells", "cantrips", "spell", "cantrip"],
  specTalents: ["spec-talents", "specialization-talents", "chapter-5-specialization-talents", "specialization", "specializations"],
  equipment: ["equipment", "chapter-6-equipment", "items", "gear", "item"],
};

function descriptionText(item) {
  const raw = String(item?.system?.description?.value ?? item?.system?.description ?? "");
  return raw
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .trim();
}

/**
 * Canonical MythCraft skill list used to validate parsed profession skill options.
 * Keys are lowercase trimmed skill names (without * markers).
 */
export const MYTHCRAFT_SKILLS = new Set([
  // STR
  "applied force", "athletics", "menacing", "sprinting",
  // DEX
  "balancing", "contorting", "dancing", "sneaking", "tumbling",
  // END
  "distance running", "forced march",
  // AWR
  "animal handling", "eavesdropping", "foraging", "intuiting", "investigating",
  "navigating", "perceiving", "sheltering", "tracking",
  // INT
  "alchemy", "appraising", "arcana", "art", "astrology", "astronomy",
  "biology", "brewing", "calligraphy", "carpentry", "cartography",
  "chemistry", "cobbling", "cooking", "disguising", "dungeoneering",
  "economics", "engineering", "evading", "forging", "geography",
  "glassblowing", "history", "jeweling", "law", "leatherworking",
  "lockpicking", "masonry", "medicine", "military", "nature", "painting",
  "politics", "pottery", "religion", "sleight of hand", "smithing",
  "weaving", "woodcarving", "vehicles", "vehicles [land]", "vehicles [water]",
  // CHA
  "deceiving", "empathy", "entertaining", "gossiping", "instrument",
  "intimidating", "leadership", "persuading", "savoir faire",
  // LUCK
  "fortuity", "scavenging",
]);

/**
 * Canonical background rules library for skill points, category structures,
 * per-skill caps (including tagged skill caps), starting wealth, and encouraged professions.
 */
export const BACKGROUND_CANON_DATA = {
  "born warrior": {
    name: "Born Warrior",
    skillPoints: 12,
    defaultPerSkillCap: 4,
    taggedCaps: {},
    encouragedProfessions: {
      tag: "militant",
      bonusSkill: "Forced March",
      bonusValue: 2,
      professions: new Set(["guard", "inquisitor", "knight", "soldier", "thug"]),
    },
    skillCategories: [
      {
        category: "Athleticism",
        skills: [
          { name: "Applied Force", key: "applied force", hasStar: false },
          { name: "Athletics", key: "athletics", hasStar: false },
          { name: "Sprinting", key: "sprinting", hasStar: false },
        ],
      },
      {
        category: "Influence",
        skills: [
          { name: "Intimidating", key: "intimidating", hasStar: false },
          { name: "Leadership", key: "leadership", hasStar: false },
        ],
      },
      {
        category: "Knowledge",
        skills: [
          { name: "Geography", key: "geography", hasStar: false },
          { name: "History", key: "history", hasStar: false },
          { name: "Medicine", key: "medicine", hasStar: true },
          { name: "Military", key: "military", hasStar: false },
          { name: "Vehicles [land]", key: "vehicles [land]", hasStar: true },
        ],
      },
      {
        category: "Luck",
        skills: [
          { name: "Fortuity", key: "fortuity", hasStar: false },
          { name: "Scavenging", key: "scavenging", hasStar: false },
        ],
      },
      {
        category: "Stamina",
        skills: [
          { name: "Distance Running", key: "distance running", hasStar: false },
          { name: "Forced March", key: "forced march", hasStar: false },
          { name: "Menacing", key: "menacing", hasStar: false },
        ],
      },
      {
        category: "Survival",
        skills: [
          { name: "Animal Handling", key: "animal handling", hasStar: false },
          { name: "Dungeoneering", key: "dungeoneering", hasStar: false },
          { name: "Navigating", key: "navigating", hasStar: true },
          { name: "Sheltering", key: "sheltering", hasStar: false },
        ],
      },
    ],
  },

  "criminal": {
    name: "Criminal",
    skillPoints: 12,
    defaultPerSkillCap: 3,
    taggedCaps: {
      subterfuge: 6,
    },
    encouragedProfessions: {
      tag: "underworld",
      bonusSkill: "Intuiting",
      bonusValue: 2,
      professions: new Set(["charlatan", "sailor", "thug", "thief"]),
    },
    skillCategories: [
      {
        category: "Acrobatics",
        skills: [
          { name: "Balancing", key: "balancing", hasStar: false },
          { name: "Contorting", key: "contorting", hasStar: false },
          { name: "Tumbling", key: "tumbling", hasStar: false },
        ],
      },
      {
        category: "Athleticism",
        skills: [
          { name: "Athletics", key: "athletics", hasStar: false },
          { name: "Sprinting", key: "sprinting", hasStar: false },
        ],
      },
      {
        category: "Crafting",
        skills: [
          { name: "Brewing", key: "brewing", hasStar: true },
          { name: "Cooking", key: "cooking", hasStar: true },
          { name: "Jeweling", key: "jeweling", hasStar: true },
          { name: "Painting", key: "painting", hasStar: true },
          { name: "Pottery", key: "pottery", hasStar: true },
          { name: "Weaving", key: "weaving", hasStar: true },
          { name: "Woodcarving", key: "woodcarving", hasStar: true },
        ],
      },
      {
        category: "Influence",
        skills: [
          { name: "Deceiving", key: "deceiving", hasStar: false },
          { name: "Gossiping", key: "gossiping", hasStar: false },
          { name: "Intimidating", key: "intimidating", hasStar: false },
          { name: "Persuading", key: "persuading", hasStar: false },
        ],
      },
      {
        category: "Knowledge",
        skills: [
          { name: "Art", key: "art", hasStar: false },
          { name: "Law", key: "law", hasStar: false },
          { name: "Politics", key: "politics", hasStar: false },
        ],
      },
      {
        category: "Luck",
        skills: [
          { name: "Fortuity", key: "fortuity", hasStar: false },
          { name: "Scavenging", key: "scavenging", hasStar: false },
        ],
      },
      {
        category: "Observation",
        skills: [
          { name: "Appraising", key: "appraising", hasStar: false },
          { name: "Eavesdropping", key: "eavesdropping", hasStar: false },
          { name: "Intuiting", key: "intuiting", hasStar: false },
          { name: "Investigating", key: "investigating", hasStar: false },
          { name: "Perceiving", key: "perceiving", hasStar: false },
        ],
      },
      {
        category: "Performance",
        skills: [
          { name: "Entertaining", key: "entertaining", hasStar: false },
          { name: "Savoir Faire", key: "savoir faire", hasStar: false },
        ],
      },
      {
        category: "Subterfuge",
        skills: [
          { name: "Disguising", key: "disguising", hasStar: true },
          { name: "Evading", key: "evading", hasStar: false },
          { name: "Forging", key: "forging", hasStar: true },
          { name: "Lockpicking", key: "lockpicking", hasStar: true },
          { name: "Sleight of Hand", key: "sleight of hand", hasStar: false },
        ],
      },
      {
        category: "Survival",
        skills: [
          { name: "Dungeoneering", key: "dungeoneering", hasStar: false },
          { name: "Sneaking", key: "sneaking", hasStar: false },
        ],
      },
    ],
  },

  "entrepreneur": {
    name: "Entrepreneur",
    skillPoints: 12,
    defaultPerSkillCap: 3,
    taggedCaps: {
      crafting: 6,
    },
    encouragedProfessions: {
      tag: "mercantile",
      bonusSkill: "Appraising",
      bonusValue: 2,
      professions: new Set(["charlatan", "entertainer", "guard", "sailor", "trader"]),
    },
    skillCategories: [
      {
        category: "Crafting",
        skills: [
          { name: "Alchemy", key: "alchemy", hasStar: true },
          { name: "Brewing", key: "brewing", hasStar: true },
          { name: "Calligraphy", key: "calligraphy", hasStar: true },
          { name: "Carpentry", key: "carpentry", hasStar: true },
          { name: "Cartography", key: "cartography", hasStar: true },
          { name: "Cobbling", key: "cobbling", hasStar: true },
          { name: "Cooking", key: "cooking", hasStar: true },
          { name: "Glassblowing", key: "glassblowing", hasStar: true },
          { name: "Jeweling", key: "jeweling", hasStar: true },
          { name: "Leatherworking", key: "leatherworking", hasStar: true },
          { name: "Masonry", key: "masonry", hasStar: true },
          { name: "Painting", key: "painting", hasStar: true },
          { name: "Pottery", key: "pottery", hasStar: true },
          { name: "Smithing", key: "smithing", hasStar: true },
          { name: "Weaving", key: "weaving", hasStar: true },
          { name: "Woodcarving", key: "woodcarving", hasStar: true },
        ],
      },
      {
        category: "Influence",
        skills: [
          { name: "Deceiving", key: "deceiving", hasStar: false },
          { name: "Empathy", key: "empathy", hasStar: false },
          { name: "Gossiping", key: "gossiping", hasStar: false },
          { name: "Persuading", key: "persuading", hasStar: false },
        ],
      },
      {
        category: "Knowledge",
        skills: [
          { name: "Art", key: "art", hasStar: false },
          { name: "Economics", key: "economics", hasStar: false },
          { name: "History", key: "history", hasStar: false },
          { name: "Law", key: "law", hasStar: false },
          { name: "Politics", key: "politics", hasStar: false },
        ],
      },
      {
        category: "Luck",
        skills: [
          { name: "Fortuity", key: "fortuity", hasStar: false },
        ],
      },
      {
        category: "Observation",
        skills: [
          { name: "Appraising", key: "appraising", hasStar: false },
          { name: "Eavesdropping", key: "eavesdropping", hasStar: false },
          { name: "Intuiting", key: "intuiting", hasStar: false },
          { name: "Perceiving", key: "perceiving", hasStar: false },
        ],
      },
      {
        category: "Performance",
        skills: [
          { name: "Entertaining", key: "entertaining", hasStar: false },
          { name: "Instrument", key: "instrument", hasStar: true },
          { name: "Savoir Faire", key: "savoir faire", hasStar: false },
        ],
      },
      {
        category: "Subterfuge",
        skills: [
          { name: "Forging", key: "forging", hasStar: true },
          { name: "Sleight of Hand", key: "sleight of hand", hasStar: false },
        ],
      },
    ],
  },

  "noble title": {
    name: "Noble Title",
    skillPoints: 12,
    defaultPerSkillCap: 4,
    taggedCaps: {},
    encouragedProfessions: {
      tag: "aristocratic",
      bonusSkill: "Gossiping",
      bonusValue: 2,
      professions: new Set(["barrister", "entertainer", "honorable", "knight", "pioneer"]),
    },
    skillCategories: [
      {
        category: "Crafting",
        skills: [
          { name: "Alchemy", key: "alchemy", hasStar: true },
          { name: "Calligraphy", key: "calligraphy", hasStar: true },
          { name: "Cartography", key: "cartography", hasStar: true },
          { name: "Painting", key: "painting", hasStar: true },
          { name: "Weaving", key: "weaving", hasStar: true },
          { name: "Woodcarving", key: "woodcarving", hasStar: true },
        ],
      },
      {
        category: "Influence",
        skills: [
          { name: "Deceiving", key: "deceiving", hasStar: false },
          { name: "Empathy", key: "empathy", hasStar: false },
          { name: "Gossiping", key: "gossiping", hasStar: false },
          { name: "Intimidating", key: "intimidating", hasStar: false },
          { name: "Leadership", key: "leadership", hasStar: false },
          { name: "Persuading", key: "persuading", hasStar: false },
        ],
      },
      {
        category: "Knowledge",
        skills: [
          { name: "Arcana", key: "arcana", hasStar: false },
          { name: "Art", key: "art", hasStar: false },
          { name: "Astrology", key: "astrology", hasStar: false },
          { name: "Astronomy", key: "astronomy", hasStar: false },
          { name: "Economics", key: "economics", hasStar: false },
          { name: "Geography", key: "geography", hasStar: false },
          { name: "History", key: "history", hasStar: false },
          { name: "Law", key: "law", hasStar: false },
          { name: "Medicine", key: "medicine", hasStar: true },
          { name: "Military", key: "military", hasStar: false },
          { name: "Politics", key: "politics", hasStar: false },
          { name: "Religion", key: "religion", hasStar: false },
        ],
      },
      {
        category: "Observation",
        skills: [
          { name: "Appraising", key: "appraising", hasStar: false },
          { name: "Eavesdropping", key: "eavesdropping", hasStar: false },
          { name: "Intuiting", key: "intuiting", hasStar: false },
          { name: "Investigating", key: "investigating", hasStar: false },
          { name: "Perceiving", key: "perceiving", hasStar: false },
        ],
      },
      {
        category: "Performance",
        skills: [
          { name: "Dancing", key: "dancing", hasStar: false },
          { name: "Entertaining", key: "entertaining", hasStar: false },
          { name: "Instrument", key: "instrument", hasStar: true },
          { name: "Savoir Faire", key: "savoir faire", hasStar: false },
        ],
      },
    ],
  },

  "noble": {
    name: "Noble",
    skillPoints: 12,
    defaultPerSkillCap: 4,
    taggedCaps: {},
    encouragedProfessions: {
      tag: "aristocratic",
      bonusSkill: "Gossiping",
      bonusValue: 2,
      professions: new Set(["barrister", "entertainer", "honorable", "knight", "pioneer"]),
    },
    skillCategories: [
      {
        category: "Crafting",
        skills: [
          { name: "Alchemy", key: "alchemy", hasStar: true },
          { name: "Calligraphy", key: "calligraphy", hasStar: true },
          { name: "Cartography", key: "cartography", hasStar: true },
          { name: "Painting", key: "painting", hasStar: true },
          { name: "Weaving", key: "weaving", hasStar: true },
          { name: "Woodcarving", key: "woodcarving", hasStar: true },
        ],
      },
      {
        category: "Influence",
        skills: [
          { name: "Deceiving", key: "deceiving", hasStar: false },
          { name: "Empathy", key: "empathy", hasStar: false },
          { name: "Gossiping", key: "gossiping", hasStar: false },
          { name: "Intimidating", key: "intimidating", hasStar: false },
          { name: "Leadership", key: "leadership", hasStar: false },
          { name: "Persuading", key: "persuading", hasStar: false },
        ],
      },
      {
        category: "Knowledge",
        skills: [
          { name: "Arcana", key: "arcana", hasStar: false },
          { name: "Art", key: "art", hasStar: false },
          { name: "Astrology", key: "astrology", hasStar: false },
          { name: "Astronomy", key: "astronomy", hasStar: false },
          { name: "Economics", key: "economics", hasStar: false },
          { name: "Geography", key: "geography", hasStar: false },
          { name: "History", key: "history", hasStar: false },
          { name: "Law", key: "law", hasStar: false },
          { name: "Medicine", key: "medicine", hasStar: true },
          { name: "Military", key: "military", hasStar: false },
          { name: "Politics", key: "politics", hasStar: false },
          { name: "Religion", key: "religion", hasStar: false },
        ],
      },
      {
        category: "Observation",
        skills: [
          { name: "Appraising", key: "appraising", hasStar: false },
          { name: "Eavesdropping", key: "eavesdropping", hasStar: false },
          { name: "Intuiting", key: "intuiting", hasStar: false },
          { name: "Investigating", key: "investigating", hasStar: false },
          { name: "Perceiving", key: "perceiving", hasStar: false },
        ],
      },
      {
        category: "Performance",
        skills: [
          { name: "Dancing", key: "dancing", hasStar: false },
          { name: "Entertaining", key: "entertaining", hasStar: false },
          { name: "Instrument", key: "instrument", hasStar: true },
          { name: "Savoir Faire", key: "savoir faire", hasStar: false },
        ],
      },
    ],
  },

  "outlander": {
    name: "Outlander",
    skillPoints: 12,
    defaultPerSkillCap: 3,
    taggedCaps: {
      survival: 6,
    },
    encouragedProfessions: {
      tag: "wanderer",
      bonusSkill: "Navigating",
      bonusValue: 2,
      professions: new Set(["nomad", "pioneer", "sailor"]),
    },
    skillCategories: [
      {
        category: "Acrobatics",
        skills: [
          { name: "Balancing", key: "balancing", hasStar: false },
          { name: "Contorting", key: "contorting", hasStar: false },
        ],
      },
      {
        category: "Athleticism",
        skills: [
          { name: "Applied Force", key: "applied force", hasStar: false },
          { name: "Athletics", key: "athletics", hasStar: false },
          { name: "Sprinting", key: "sprinting", hasStar: false },
        ],
      },
      {
        category: "Crafting",
        skills: [
          { name: "Carpentry", key: "carpentry", hasStar: true },
          { name: "Cartography", key: "cartography", hasStar: true },
          { name: "Cobbling", key: "cobbling", hasStar: true },
          { name: "Cooking", key: "cooking", hasStar: true },
          { name: "Leatherworking", key: "leatherworking", hasStar: true },
          { name: "Weaving", key: "weaving", hasStar: true },
          { name: "Woodcarving", key: "woodcarving", hasStar: true },
        ],
      },
      {
        category: "Knowledge",
        skills: [
          { name: "Astrology", key: "astrology", hasStar: false },
          { name: "Astronomy", key: "astronomy", hasStar: false },
          { name: "Geography", key: "geography", hasStar: false },
          { name: "Medicine", key: "medicine", hasStar: true },
          { name: "Vehicles [land]", key: "vehicles [land]", hasStar: true },
        ],
      },
      {
        category: "Observation",
        skills: [
          { name: "Intuiting", key: "intuiting", hasStar: false },
          { name: "Perceiving", key: "perceiving", hasStar: false },
        ],
      },
      {
        category: "Performance",
        skills: [
          { name: "Instrument", key: "instrument", hasStar: true },
        ],
      },
      {
        category: "Stamina",
        skills: [
          { name: "Distance Running", key: "distance running", hasStar: false },
          { name: "Forced March", key: "forced march", hasStar: false },
        ],
      },
      {
        category: "Survival",
        skills: [
          { name: "Animal Handling", key: "animal handling", hasStar: false },
          { name: "Dungeoneering", key: "dungeoneering", hasStar: false },
          { name: "Foraging", key: "foraging", hasStar: false },
          { name: "Nature", key: "nature", hasStar: false },
          { name: "Navigating", key: "navigating", hasStar: true },
          { name: "Sheltering", key: "sheltering", hasStar: false },
          { name: "Sneaking", key: "sneaking", hasStar: false },
          { name: "Tracking", key: "tracking", hasStar: false },
        ],
      },
    ],
  },

  "student": {
    name: "Student",
    skillPoints: 12,
    defaultPerSkillCap: 3,
    taggedCaps: {
      knowledge: 6,
    },
    encouragedProfessions: {
      tag: "academic",
      bonusSkill: "History",
      bonusValue: 2,
      professions: new Set(["archivist", "barrister", "clergy", "physician"]),
    },
    skillCategories: [
      {
        category: "Crafting",
        skills: [
          { name: "Alchemy", key: "alchemy", hasStar: true },
          { name: "Brewing", key: "brewing", hasStar: true },
          { name: "Calligraphy", key: "calligraphy", hasStar: true },
          { name: "Carpentry", key: "carpentry", hasStar: true },
          { name: "Cartography", key: "cartography", hasStar: true },
          { name: "Cobbling", key: "cobbling", hasStar: true },
          { name: "Cooking", key: "cooking", hasStar: true },
          { name: "Glassblowing", key: "glassblowing", hasStar: true },
          { name: "Jeweling", key: "jeweling", hasStar: true },
          { name: "Leatherworking", key: "leatherworking", hasStar: true },
          { name: "Masonry", key: "masonry", hasStar: true },
          { name: "Painting", key: "painting", hasStar: true },
          { name: "Pottery", key: "pottery", hasStar: true },
          { name: "Smithing", key: "smithing", hasStar: true },
          { name: "Weaving", key: "weaving", hasStar: true },
          { name: "Woodcarving", key: "woodcarving", hasStar: true },
        ],
      },
      {
        category: "Influence",
        skills: [
          { name: "Deceiving", key: "deceiving", hasStar: false },
          { name: "Gossiping", key: "gossiping", hasStar: false },
          { name: "Persuading", key: "persuading", hasStar: false },
        ],
      },
      {
        category: "Knowledge",
        skills: [
          { name: "Arcana", key: "arcana", hasStar: false },
          { name: "Art", key: "art", hasStar: false },
          { name: "Astrology", key: "astrology", hasStar: false },
          { name: "Astronomy", key: "astronomy", hasStar: false },
          { name: "Economics", key: "economics", hasStar: false },
          { name: "Engineering", key: "engineering", hasStar: false },
          { name: "Geography", key: "geography", hasStar: false },
          { name: "History", key: "history", hasStar: false },
          { name: "Law", key: "law", hasStar: false },
          { name: "Medicine", key: "medicine", hasStar: true },
          { name: "Military", key: "military", hasStar: false },
          { name: "Politics", key: "politics", hasStar: false },
          { name: "Religion", key: "religion", hasStar: false },
        ],
      },
      {
        category: "Observation",
        skills: [
          { name: "Appraising", key: "appraising", hasStar: false },
          { name: "Eavesdropping", key: "eavesdropping", hasStar: false },
          { name: "Investigating", key: "investigating", hasStar: false },
        ],
      },
      {
        category: "Performance",
        skills: [
          { name: "Dancing", key: "dancing", hasStar: false },
          { name: "Entertaining", key: "entertaining", hasStar: false },
          { name: "Instrument", key: "instrument", hasStar: true },
        ],
      },
      {
        category: "Subterfuge",
        skills: [
          { name: "Disguising", key: "disguising", hasStar: true },
          { name: "Forging", key: "forging", hasStar: true },
        ],
      },
      {
        category: "Survival",
        skills: [
          { name: "Animal Handling", key: "animal handling", hasStar: false },
          { name: "Navigating", key: "navigating", hasStar: true },
        ],
      },
    ],
  },

  "true believer": {
    name: "True Believer",
    skillPoints: 12,
    defaultPerSkillCap: 4,
    taggedCaps: {},
    encouragedProfessions: {
      tag: "religious",
      bonusSkill: "Religion",
      bonusValue: 2,
      professions: new Set(["clergy", "inquisitor", "physician"]),
    },
    skillCategories: [
      {
        category: "Crafting",
        skills: [
          { name: "Alchemy", key: "alchemy", hasStar: true },
          { name: "Brewing", key: "brewing", hasStar: true },
          { name: "Calligraphy", key: "calligraphy", hasStar: true },
          { name: "Cooking", key: "cooking", hasStar: true },
          { name: "Jeweling", key: "jeweling", hasStar: true },
          { name: "Painting", key: "painting", hasStar: true },
          { name: "Pottery", key: "pottery", hasStar: true },
          { name: "Weaving", key: "weaving", hasStar: true },
          { name: "Woodcarving", key: "woodcarving", hasStar: true },
        ],
      },
      {
        category: "Influence",
        skills: [
          { name: "Deceiving", key: "deceiving", hasStar: false },
          { name: "Empathy", key: "empathy", hasStar: false },
          { name: "Gossiping", key: "gossiping", hasStar: false },
          { name: "Intimidating", key: "intimidating", hasStar: false },
          { name: "Leadership", key: "leadership", hasStar: false },
          { name: "Persuading", key: "persuading", hasStar: false },
        ],
      },
      {
        category: "Knowledge",
        skills: [
          { name: "Arcana", key: "arcana", hasStar: false },
          { name: "Art", key: "art", hasStar: false },
          { name: "Economics", key: "economics", hasStar: false },
          { name: "Geography", key: "geography", hasStar: false },
          { name: "History", key: "history", hasStar: false },
          { name: "Law", key: "law", hasStar: false },
          { name: "Medicine", key: "medicine", hasStar: true },
          { name: "Politics", key: "politics", hasStar: false },
          { name: "Religion", key: "religion", hasStar: false },
        ],
      },
      {
        category: "Luck",
        skills: [
          { name: "Fortuity", key: "fortuity", hasStar: false },
        ],
      },
      {
        category: "Observation",
        skills: [
          { name: "Intuiting", key: "intuiting", hasStar: false },
          { name: "Perceiving", key: "perceiving", hasStar: false },
        ],
      },
      {
        category: "Performance",
        skills: [
          { name: "Entertaining", key: "entertaining", hasStar: false },
          { name: "Instrument", key: "instrument", hasStar: true },
          { name: "Savoir Faire", key: "savoir faire", hasStar: false },
        ],
      },
      {
        category: "Stamina",
        skills: [
          { name: "Forced March", key: "forced march", hasStar: false },
        ],
      },
      {
        category: "Survival",
        skills: [
          { name: "Animal Handling", key: "animal handling", hasStar: false },
          { name: "Navigating", key: "navigating", hasStar: true },
        ],
      },
    ],
  },

  "knave": {
    name: "Knave",
    skillPoints: 0,
    defaultPerSkillCap: 0,
    taggedCaps: {},
    fixedSkills: [
      { name: "Savoir Faire", key: "savoir faire", value: 4 },
    ],
    encouragedProfessions: null,
    dualProfession: true,
    startingWealth: { formula: "5d20*2", average: 104 },
    skillCategories: [],
  },

  "urchin": {
    name: "Urchin",
    skillPoints: 24,
    defaultPerSkillCap: 6,
    taggedCaps: {},
    encouragedProfessions: null,
    hasNoProfession: true,
    startingWealth: { formula: "5d20", average: 52 },
    skillCategories: [],
  },
};

/**
 * Backward compatibility alias for BACKGROUND_ENCOURAGED_PROFESSIONS.
 */
export const BACKGROUND_ENCOURAGED_PROFESSIONS = Object.fromEntries(
  Object.entries(BACKGROUND_CANON_DATA)
    .filter(([k, v]) => v.encouragedProfessions)
    .map(([k, v]) => [k, v.encouragedProfessions])
);

/**
 * Returns the individual per-skill cap for a skill under the character's background,
 * accounting for background category caps (e.g. +6 Subterfuge for Criminals, +6 Crafting for Entrepreneurs).
 * @param {object} parsedBackground
 * @param {string} skillName
 * @param {string} [categoryName=""]
 * @returns {number}
 */
export function getBackgroundSkillCap(parsedBackground, skillName, categoryName = "") {
  if (!parsedBackground) return 4;
  const sNorm = (skillName || "").toLowerCase().trim();
  const cNorm = (categoryName || "").toLowerCase().trim();

  if (parsedBackground.taggedCaps) {
    for (const [tag, cap] of Object.entries(parsedBackground.taggedCaps)) {
      const t = tag.toLowerCase().trim();
      if (cNorm === t) return cap;
      if (MYTHCRAFT_SKILL_CATEGORIES[t]?.includes(sNorm)) return cap;
    }
  }

  return parsedBackground.defaultPerSkillCap ?? parsedBackground.perSkillCap ?? 4;
}

/**
 * Discovers and groups all available MythCraft compendiums.
 * @returns {Record<string, Array<CompendiumCollection>>}
 */
export function getAvailableCompendiums() {
  const grouped = {
    lineages: [],
    bops: [],
    classes: [],
    magic: [],
    spells: [],
    specTalents: [],
    equipment: [],
    all: [],
  };

  if (!globalThis.game?.packs) return grouped;

  // Custom compendiums configured by user in settings
  const customConfig = globalThis.game?.settings?.get("mythcraft-essence-sheet", "customTalentCompendiums") || [];
  const customPackMap = new Map();
  for (const entry of customConfig) {
    if (entry.pack) {
      const clean = entry.pack.toLowerCase().trim();
      customPackMap.set(clean, entry);
      if (clean.includes(".")) {
        customPackMap.set(clean.split(".").pop(), entry);
      }
    }
  }

  for (const pack of game.packs.values()) {
    if (pack.documentName !== "Item") continue;

    const collectionId = (pack.collection || "").toLowerCase();
    const metadataId = (pack.metadata?.id || "").toLowerCase();
    const packTitle = (pack.metadata?.label || pack.title || "").toLowerCase();

    grouped.all.push(pack);

    // 1. Check custom configured compendiums
    const customEntry = customPackMap.get(collectionId) || 
                        customPackMap.get(metadataId) || 
                        customPackMap.get(packTitle) ||
                        Array.from(customPackMap.entries()).find(([k]) => collectionId.includes(k) || k.includes(collectionId) || packTitle.includes(k))?.[1];

    if (customEntry) {
      pack._customCategory = customEntry.category || "class";
      pack._customParent = customEntry.parentName || "";
      pack._customTrack = customEntry.trackName || "";

      if (customEntry.category === "class" || customEntry.category === "subclass") {
        if (!grouped.classes.includes(pack)) grouped.classes.push(pack);
      } else if (customEntry.category === "magic") {
        if (!grouped.magic.includes(pack)) grouped.magic.push(pack);
      } else if (customEntry.category === "spells" || customEntry.category === "spell") {
        if (!grouped.spells.includes(pack)) grouped.spells.push(pack);
      } else if (customEntry.category === "specialization") {
        if (!grouped.specTalents.includes(pack)) grouped.specTalents.push(pack);
      } else if (customEntry.category === "lineage" || customEntry.category === "sublineage" || customEntry.category === "lineage-starting" || customEntry.category === "lineage-all") {
        if (!grouped.lineages.includes(pack)) grouped.lineages.push(pack);
      } else if (customEntry.category === "bops" || customEntry.category === "background" || customEntry.category === "profession") {
        if (!grouped.bops.includes(pack)) grouped.bops.push(pack);
      } else if (customEntry.category === "equipment") {
        if (!grouped.equipment.includes(pack)) grouped.equipment.push(pack);
      }
      continue;
    }

    // 2. Check official compendium naming rules
    if (OFFICIAL_PACK_NAMES.lineages.some(k => collectionId.includes(k) || packTitle.includes(k))) {
      if (!grouped.lineages.includes(pack)) grouped.lineages.push(pack);
    } else if (OFFICIAL_PACK_NAMES.bops.some(k => collectionId.includes(k) || packTitle.includes(k))) {
      if (!grouped.bops.includes(pack)) grouped.bops.push(pack);
    } else if (OFFICIAL_PACK_NAMES.classes.some(k => collectionId.includes(k) || packTitle.includes(k))) {
      if (!grouped.classes.includes(pack)) grouped.classes.push(pack);
    } else if (OFFICIAL_PACK_NAMES.magic.some(k => collectionId.includes(k) || packTitle.includes(k))) {
      if (!grouped.magic.includes(pack)) grouped.magic.push(pack);
    } else if (OFFICIAL_PACK_NAMES.spells.some(k => collectionId.includes(k) || packTitle.includes(k))) {
      if (!grouped.spells.includes(pack)) grouped.spells.push(pack);
    } else if (OFFICIAL_PACK_NAMES.specTalents.some(k => collectionId.includes(k) || packTitle.includes(k))) {
      if (!grouped.specTalents.includes(pack)) grouped.specTalents.push(pack);
    } else if (OFFICIAL_PACK_NAMES.equipment.some(k => collectionId.includes(k) || packTitle.includes(k))) {
      if (!grouped.equipment.includes(pack)) grouped.equipment.push(pack);
    }

    // Also include packs whose id/title explicitly references spells or cantrips into grouped.spells
    // without removing combined Magic & Spells packs from grouped.magic
    if (OFFICIAL_PACK_NAMES.spells.some(k => collectionId.includes(k) || packTitle.includes(k))) {
      if (!grouped.spells.includes(pack)) grouped.spells.push(pack);
    }
  }

  return grouped;
}

/**
 * Returns the hierarchical folder name chain for a compendium document.
 * @param {Item} doc
 * @param {CompendiumCollection} [pack=null]
 * @returns {Array<string>}
 */
export function getDocumentFolderChain(doc, pack = null) {
  if (doc?._folderChain && Array.isArray(doc._folderChain) && doc._folderChain.length > 0) {
    return doc._folderChain;
  }
  const chain = [];
  if (!doc) return chain;

  // 1. If doc.folder is a Folder document with getParentFolders() (standard Foundry Document)
  if (doc.folder && typeof doc.folder === "object") {
    if (typeof doc.folder.getParentFolders === "function") {
      try {
        const parents = doc.folder.getParentFolders();
        const fullChain = [...parents.reverse(), doc.folder]
          .map(f => String(f?.name || "").trim())
          .filter(Boolean);
        if (fullChain.length > 0) return fullChain;
      } catch (e) {
        // Fall through to manual traversal
      }
    }
    // Object-based hierarchy traversal
    let cur = doc.folder;
    const visitedObjs = new Set();
    while (cur && typeof cur === "object" && !visitedObjs.has(cur.id || cur._id || cur)) {
      visitedObjs.add(cur.id || cur._id || cur);
      if (cur.name) chain.unshift(String(cur.name).trim());
      cur = cur.folder && typeof cur.folder === "object" ? cur.folder : null;
    }
    if (chain.length > 0) return chain;
  }

  // 2. Collection-based traversal using folder ID
  const targetPack = pack || doc._compendiumPack || (doc.pack && globalThis.game?.packs?.get(doc.pack));
  const folderCollection = targetPack?.folders || globalThis.game?.folders;

  let folderId = typeof doc.folder === "string" 
    ? doc.folder 
    : (doc.folder?.id || doc.folder?._id || doc._source?.folder);

  const visited = new Set();
  while (folderId && !visited.has(folderId)) {
    visited.add(folderId);
    const f = folderCollection?.get?.(folderId) || (globalThis.game?.folders?.get?.(folderId));
    if (!f) break;
    if (f.name) chain.unshift(String(f.name).trim());
    folderId = typeof f.folder === "string" 
      ? f.folder 
      : (f.folder?.id || f.folder?._id || f.parent?.id || f._source?.folder);
  }

  // 3. Compendium source lookup for embedded actor items
  if (chain.length === 0) {
    const sourceId = doc.flags?.core?.sourceId || doc._stats?.compendiumSource || (doc.pack ? `Compendium.${doc.pack}.Item.${doc.id}` : "");
    if (sourceId && globalThis.game?.packs) {
      const match = sourceId.match(/^Compendium\.([^.]+)\.([^.]+)\.(?:Item|Document)\.([^.]+)$/i) || sourceId.match(/^Compendium\.([^.]+)\.([^.]+)$/i);
      if (match) {
        const packKey = `${match[1]}.${match[2]}`;
        const packObj = globalThis.game.packs.get(packKey);
        if (packObj) {
          const entryId = match[3] || doc.id || doc._id;
          const entry = packObj.index?.get?.(entryId);
          let fId = entry?.folder || (typeof doc.folder === "string" ? doc.folder : null);
          const folderCollection = packObj.folders || globalThis.game.folders;
          const visitedSource = new Set();
          while (fId && !visitedSource.has(fId)) {
            visitedSource.add(fId);
            const f = folderCollection?.get?.(fId) || globalThis.game.folders?.get?.(fId);
            if (!f) break;
            if (f.name) chain.unshift(String(f.name).trim());
            fId = typeof f.folder === "string" ? f.folder : (f.folder?.id || f.folder?._id || f.parent?.id);
          }
        }
      }
    }
  }

  return chain;
}

/**
 * Safely loads all documents from an array of compendiums with attached folder chains.
 * @param {Array<CompendiumCollection>} packs
 * @param {object} [filter={}]
 * @returns {Promise<Array<Item>>}
 */
export async function loadPacksDocuments(packs, filter = {}) {
  const documents = [];
  if (!Array.isArray(packs)) return documents;

  // Deduplicate packs
  const seenPackKeys = new Set();
  const uniquePacks = [];
  for (const pack of packs) {
    if (!pack) continue;
    const pKey = (pack.collection || pack.metadata?.id || pack.title || String(pack)).toLowerCase();
    if (!seenPackKeys.has(pKey)) {
      seenPackKeys.add(pKey);
      uniquePacks.push(pack);
    }
  }

  const seenDocIds = new Set();
  const seenDocNames = new Set();

  for (const pack of uniquePacks) {
    try {
      const docs = await pack.getDocuments();
      for (const doc of docs) {
        if (filter.type && doc.type !== filter.type) continue;
        const docId = doc.id || doc._id;
        const normName = normalizeTalentName(doc.name);
        if (docId && seenDocIds.has(docId)) continue;
        if (filter.type === "talent" && normName && seenDocNames.has(normName)) continue;
        if (docId) seenDocIds.add(docId);
        if (normName) seenDocNames.add(normName);

        doc._folderChain = getDocumentFolderChain(doc, pack);
        doc._compendiumPack = pack;
        doc._customCategory = pack._customCategory || null;
        doc._customParent = pack._customParent || null;
        doc._customTrack = pack._customTrack || null;
        if (doc.type === "talent") {
          const structured = extractTalentStructuredTags(doc);
          if (structured.directTags.length > 0) {
            doc._synthesizedTags = structured.directTags;
          }
        }
        documents.push(doc);
      }
    } catch (e) {
      console.warn(`mythcraft-essence-sheet | Error loading pack ${pack.collection}:`, e);
    }
  }
  return documents;
}

/* ─────────────────────────────────────────────────────────────────────────
 *  Text Parsing: Lineages, Attributes, Prerequisites & Bonuses
 * ──────────────────────────────────────────────────────────────────────── */

/**
 * Parses bonus attribute points given by lineage features or talents.
 * (e.g. "Gain +1 Attribute Point", "gain +2 attribute points")
 * @param {string|Item} itemOrText
 * @returns {number}
 */
export function parseAttributeBonusPoints(itemOrText) {
  const text = typeof itemOrText === "string"
    ? itemOrText.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()
    : descriptionText(itemOrText);

  const match = text.match(/gain\s*\+?(\d+)\s*(?:additional\s*)?attribute\s*points?/i);
  return match ? parseInt(match[1], 10) : 0;
}

export const MYTHCRAFT_SKILL_CATEGORIES = {
  acrobatics: ["balancing", "contorting", "tumbling"],
  athleticism: ["applied force", "athletics", "sprinting"],
  crafting: [
    "alchemy", "brewing", "calligraphy", "carpentry", "cartography",
    "cobbling", "cooking", "glassblowing", "jeweling", "leatherworking",
    "masonry", "painting", "pottery", "smithing", "weaving", "woodcarving"
  ],
  influence: ["deceiving", "empathy", "gossiping", "intimidating", "leadership", "persuading"],
  knowledge: [
    "arcana", "art", "astrology", "astronomy", "biology", "chemistry",
    "economics", "engineering", "geography", "history", "law", "medicine",
    "military", "politics", "religion", "vehicles [land]", "vehicles [water]", "vehicles"
  ],
  luck: ["fortuity", "scavenging"],
  observation: ["appraising", "eavesdropping", "intuiting", "investigating", "perceiving"],
  performance: ["dancing", "entertaining", "instrument", "savoir faire"],
  stamina: ["distance running", "forced march", "menacing"],
  subterfuge: ["disguising", "evading", "forging", "lockpicking", "sleight of hand"],
  survival: [
    "animal handling", "dungeoneering", "foraging", "nature", "navigating",
    "sheltering", "sneaking", "tracking"
  ]
};

/**
 * Parses bonus skill points, matching tags, eligible skill categories, fixed skill bonuses,
 * and individual per-skill cap from a lineage feature or talent.
 * @param {string|Item} itemOrText
 * @returns {{ name: string, points: number, tag: string, tags: Array<string>, perSkillCap: number|null, skillCategories: Array<{ category: string, skills: Array<{ name: string, key: string, hasStar: boolean }> }>, fixedSkills: Array<{ name: string, value: number }> }}
 */
export function parseFeatureSkillData(itemOrText) {
  const featureName = typeof itemOrText === "object" && itemOrText?.name ? String(itemOrText.name).trim() : "Lineage Feature";
  const desc = typeof itemOrText === "string"
    ? itemOrText.replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li|h[1-6]|tr)>/gi, "\n").replace(/<[^>]+>/g, " ").trim()
    : descriptionText(itemOrText);

  let points = 0;
  let tag = "";
  const tags = [];
  let perSkillCap = null;
  const skillCategories = [];
  const fixedSkills = [];

  const ptMatch = desc.match(/gain\s*\+?(\d+)\s*(?:additional\s*)?skill\s*points?(?:\s*(?:to\s*spend\s*on|to|in|that\s*you\s*can\s*spend\s*on)\s*(?:any\s*skills?\s*(?:with\s*the\s*)?|one\s*skill\s*(?:of\s*your\s*choice\s*)?(?:with\s*the\s*)?)?([a-zA-Z\s]+?)(?:\s*tags?|\s*skills?|\.|\n|$))?/i);
  if (ptMatch) {
    points = parseInt(ptMatch[1], 10);
    if (ptMatch[2]) {
      const rawTagPhrase = ptMatch[2]
        .trim()
        .toLowerCase()
        .replace(/^(?:any\s*of\s*the\s*following|the\s*following|skills?\s*with\s*the|with\s*the|one\s*skill\s*of\s*your\s*choice\s*with\s*the|one\s*skill\s*with\s*the)\s*/i, "")
        .trim();
      if (rawTagPhrase && !/^(?:any|following|the\s*following)$/i.test(rawTagPhrase)) {
        const splitTags = rawTagPhrase.split(/\s+or\s+|\s*,\s*|\s+and\s+/).map(s => s.trim()).filter(s => MYTHCRAFT_SKILL_CATEGORIES[s]);
        if (splitTags.length > 0) {
          tags.push(...splitTags);
          tag = splitTags[0];
        } else if (MYTHCRAFT_SKILL_CATEGORIES[rawTagPhrase]) {
          tags.push(rawTagPhrase);
          tag = rawTagPhrase;
        }
      }
    }
  }

  const capMatch = desc.match(/put\s*up\s*to\s*\+?(\d+)\s*points?\s*into\s*any\s*individual\s*skill/i)
    || desc.match(/cannot\s*(?:put|spend)\s*more\s*than\s*\+?(\d+)\s*points?\s*(?:into|on)\s*a\s*single\s*skill/i);
  if (capMatch) {
    perSkillCap = parseInt(capMatch[1], 10);
  } else if (points > 0 && /on\s+one\s+skill|to\s+one\s+skill/i.test(desc)) {
    perSkillCap = points;
  } else if (points > 0) {
    perSkillCap = 4;
  }

  // Parse explicit categorized skill lists if present (e.g. Forest Steward, Celestial Lorist, Star Gazer, Deep Dweller, Mountainborn, Ruin Dweller)
  if (points > 0 && /following\s*skills/i.test(desc)) {
    const afterHeader = desc.split(/(?:individual\s*skill|single\s*skill[^\.\n\r]*|following\s*skills)[\.\:]?/i);
    const listBlock = afterHeader[afterHeader.length - 1] || "";
    const lines = listBlock.split(/[\n\r]+/);
    let currentCategory = "";
    for (const rawLine of lines) {
      const cleanLine = rawLine.replace(/^[•\-\*]\s*/, "").trim();
      if (!cleanLine) continue;
      if (cleanLine.endsWith(":") && cleanLine.length < 30) {
        currentCategory = cleanLine.slice(0, -1).replace(/\*/g, "").trim();
        continue;
      }
      const colonIdx = cleanLine.indexOf(":");
      let catName = currentCategory || "Eligible Skills";
      let skillsPart = cleanLine;
      if (colonIdx !== -1 && colonIdx < 28) {
        catName = cleanLine.slice(0, colonIdx).replace(/\*/g, "").trim();
        skillsPart = cleanLine.slice(colonIdx + 1).trim();
        currentCategory = "";
      }
      const parsedSkills = skillsPart.split(",").map(s => {
        const raw = s.trim().replace(/[\.]+$/, "").trim();
        const hasStar = raw.includes("*") || catName.includes("*");
        let name = raw.replace(/\*/g, "").replace(/\s*\[choose\s+[^\]]+\]/i, "").replace(/\s+of\s*\[choose\s+[^\]]+\]/i, "").trim();
        if (name.toLowerCase() === "forage") name = "Foraging";
        return { name, key: name.toLowerCase(), hasStar };
      }).filter(s => s.name && (MYTHCRAFT_SKILLS.has(s.key) || Array.from(MYTHCRAFT_SKILLS).some(k => s.key.startsWith(k))));

      if (parsedSkills.length > 0) {
        skillCategories.push({ category: catName, skills: parsedSkills });
      }
    }
  }

  // If no explicit skill list was found, build skillCategories from matched tags (or all categories if unrestricted)
  if (points > 0 && skillCategories.length === 0) {
    const starSkills = new Set([
      "alchemy", "brewing", "calligraphy", "carpentry", "cartography",
      "cobbling", "cooking", "glassblowing", "jeweling", "leatherworking",
      "masonry", "painting", "pottery", "smithing", "weaving", "woodcarving",
      "disguising", "forging", "lockpicking", "instrument", "vehicles", "vehicles [land]", "vehicles [water]", "medicine", "navigating"
    ]);
    const targetTags = tags.length > 0 ? tags : Object.keys(MYTHCRAFT_SKILL_CATEGORIES);
    for (const t of targetTags) {
      const catList = MYTHCRAFT_SKILL_CATEGORIES[t];
      if (!catList) continue;
      const catName = t.charAt(0).toUpperCase() + t.slice(1);
      skillCategories.push({
        category: catName,
        skills: catList.map(sk => {
          const cleanName = sk.replace(/\*/g, "").trim();
          const titleName = cleanName.split(" ").map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
          return { name: titleName, key: cleanName.toLowerCase(), hasStar: starSkills.has(cleanName.toLowerCase()) };
        }),
      });
    }
  }

  // Parse fixed unconditional skill bonuses (e.g. Plains Elf Keen Eye: "Gain +4 Perceiving.")
  const fixedMatches = [...desc.matchAll(/gain\s*\+(\d+)\s+([a-zA-Z\s]+?)(?:\.|,|\n|$)/gi)];
  for (const m of fixedMatches) {
    const val = parseInt(m[1], 10);
    const cand = m[2].trim().replace(/\*/g, "").trim();
    const candLower = cand.toLowerCase();
    if (val > 0 && MYTHCRAFT_SKILLS.has(candLower)) {
      fixedSkills.push({
        name: cand.split(" ").map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(" "),
        value: val,
        source: featureName,
      });
    }
  }

  return { name: featureName, points, tag, tags, perSkillCap, skillCategories, fixedSkills };
}

/**
 * Parses bonus skill points granted by lineage features or talents.
 * (e.g. "Gain +4 Skill Points", "gain +2 additional skill points")
 * @param {string|Item} itemOrText
 * @returns {number}
 */
export function parseFeatureSkillPointBonus(itemOrText) {
  return parseFeatureSkillData(itemOrText).points;
}

/**
 * Parses all sources of bonus attribute points from a lineage and its starting/chosen features.
 * @param {Item} [lineage]
 * @param {Array<Item>} [startingFeatures=[]]
 * @param {Item|Array<Item>} [uniqueFeatures=null]
 * @returns {{ total: number, sources: Array<{ name: string, points: number }> }}
 */
export function parseLineageAttributeBonusSources(lineage = null, startingFeatures = [], uniqueFeatures = null) {
  const sources = [];
  let total = 0;

  let startingBonusTotal = 0;
  for (const feature of (Array.isArray(startingFeatures) ? startingFeatures : [])) {
    if (!feature) continue;
    const pts = parseAttributeBonusPoints(feature);
    if (pts > 0) {
      sources.push({ name: feature.name, points: pts });
      total += pts;
      startingBonusTotal += pts;
    }
  }

  // Avoid double-counting if lineage description repeats a starting feature bonus
  if (lineage && startingBonusTotal === 0) {
    const pts = parseAttributeBonusPoints(lineage);
    if (pts > 0) {
      sources.unshift({ name: lineage.name, points: pts });
      total += pts;
    }
  }

  const uniqueList = Array.isArray(uniqueFeatures) ? uniqueFeatures : (uniqueFeatures ? [uniqueFeatures] : []);
  const seenUniqueKeys = new Set();
  for (const uf of uniqueList) {
    if (!uf) continue;
    const key = String(uf.id || uf._id || uf.name || "").toLowerCase();
    if (key && seenUniqueKeys.has(key)) continue;
    if (key) seenUniqueKeys.add(key);
    const pts = parseAttributeBonusPoints(uf);
    if (pts > 0) {
      sources.push({ name: uf.name, points: pts });
      total += pts;
    }
  }

  return { total, sources };
}

/**
 * Parses the milestone feature progression note from a lineage description.
 * @param {Item} lineage
 * @returns {string}
 */
export function parseLineageMilestones(lineage) {
  if (!lineage) return "";
  const desc = descriptionText(lineage);
  const match = desc.match(/(In addition to the unique feature you selected at level 1,[\s\S]*?Choose from (?:the )?All[^\.\n\r]*Features[^\.\n\r]*\.)/i)
    || desc.match(/(You gain an additional feature at (?:the )?5th, 10th, 15th, 20th, 25th, and 29th levels\.[\s\S]*?Choose from (?:the )?All[^\.\n\r]*Features[^\.\n\r]*\.)/i);
  if (match) return match[1].replace(/\s+/g, " ").trim();

  const lineageName = lineage.name?.replace(/ lineage$/i, "") || "Lineage";
  return `You gain additional lineage features at 5th, 10th, 15th, 20th, 25th, and 29th levels. Choose from All ${lineageName} Features.`;
}

/**
 * Parses maximum attribute value permitted for a character level.
 * Rule: At level 1 and 2, attributes cannot exceed +2. At levels 3 and 4, +3.
 * Formula: floor(level / 2) + 1 (with minimum of 2).
 * @param {number} level
 * @returns {number}
 */
export function getAttributeLevelCap(level = 1) {
  const lvl = Math.max(1, parseInt(level, 10) || 1);
  return Math.ceil(lvl / 2) + 1;
}

/**
 * Calculates attribute points cost and validation.
 * Starting pool: 5 points.
 * Rule: Taking negative attributes (e.g. -1) grants +1 point back to pool.
 * @param {Record<string, number>} attributes - Current assigned values
 * @param {number} [bonusPoints=0] - Additional points gained from talents/lineages
 * @param {number} [basePool=5] - Base starting points
 * @returns {{ remaining: number, spent: number, totalPool: number, isValid: boolean }}
 */
export function calculateAttributePool(attributes = {}, bonusPoints = 0, basePool = 5) {
  const totalPool = basePool + (Number(bonusPoints) || 0);
  let spent = 0;

  for (const [key, val] of Object.entries(attributes)) {
    const num = Number(val) || 0;
    spent += num; // Positive values cost points, negative values return points
  }

  const remaining = totalPool - spent;
  return {
    remaining,
    spent,
    totalPool,
    isValid: remaining >= 0,
  };
}

/* ─────────────────────────────────────────────────────────────────────────
 *  Text Parsing: Backgrounds, Skill Points & Wealth
 * ──────────────────────────────────────────────────────────────────────── */

/**
 * Parses background items for Skill Points, caps, eligible skills, starting wealth, and encouraged profession tags.
 * @param {Item} item
 * @returns {{ skillPoints: number, perSkillCap: number, eligibleSkills: Array<string>, skillCategories: Array<{ category: string, skills: Array<{ name: string, key: string, hasStar: boolean }> }>, startingWealth: { formula: string, average: number }, encouragedProfessions: { tag: string, bonusSkill: string, bonusValue: number, rawProfessionUuids: Array<string> } }}
 */
export function parseBackgroundData(item) {
  const desc = descriptionText(item);
  const rawDesc = String(item?.system?.description?.value ?? item?.system?.description ?? "");
  const clean = desc;

  // 1. Check static library canonical background data first
  const bgNameKey = String(item?.name || "").toLowerCase().replace(/ background$/i, "").trim();
  const canon = BACKGROUND_CANON_DATA[bgNameKey] || (bgNameKey === "noble" ? BACKGROUND_CANON_DATA["noble title"] : null);

  let skillPoints = canon ? (canon.skillPoints ?? 12) : 12;
  let perSkillCap = canon ? (canon.defaultPerSkillCap ?? 4) : 4;
  let taggedCaps = canon ? (canon.taggedCaps || {}) : {};
  let eligibleSkills = canon ? (canon.skillCategories ? canon.skillCategories.flatMap(c => c.skills.map(s => s.name.toLowerCase())) : []) : [];
  let skillCategories = canon ? (canon.skillCategories ? canon.skillCategories.map(c => ({ category: c.category, skills: c.skills.map(s => ({ ...s })) })) : []) : [];
  let fixedSkills = canon?.fixedSkills ? [...canon.fixedSkills] : [];

  let encouragedTag = canon?.encouragedProfessions ? canon.encouragedProfessions.tag : "";
  let encouragedBonusSkill = canon?.encouragedProfessions ? canon.encouragedProfessions.bonusSkill : "";
  let encouragedBonusValue = canon?.encouragedProfessions ? canon.encouragedProfessions.bonusValue : 0;
  let encouragedProfessionsLib = canon?.encouragedProfessions || null;

  if (!canon) {
    // Prefer native BackgroundModel fields when present
    const nativeSp = typeof item?.system?.skillPoints === "object"
      ? (item.system.skillPoints?.value ?? item.system.skillPoints?.total)
      : item?.system?.skillPoints;
    if (Number.isFinite(Number(nativeSp)) && Number(nativeSp) > 0) {
      skillPoints = Number(nativeSp);
    } else {
      const spMatch = desc.match(/gain\s*\+?(\d+)\s*skill\s*points?/i);
      if (spMatch) skillPoints = parseInt(spMatch[1], 10);
    }

    const capMatch = desc.match(/put\s*up\s*to\s*\+?(\d+)\s*points?\s*into\s*any\s*individual\s*skill/i);
    if (capMatch) perSkillCap = parseInt(capMatch[1], 10);

    const nativeSkills = item?.system?.skills;
    if (nativeSkills && skillCategories.length === 0) {
      const rawSkillEntries = Array.isArray(nativeSkills)
        ? nativeSkills
        : (nativeSkills instanceof Set
          ? Array.from(nativeSkills)
          : (typeof nativeSkills === "object" ? Object.values(nativeSkills).flat() : []));
      const parsedNative = rawSkillEntries.map(s => {
        const rawName = String(typeof s === "object" ? (s?.name || s?.label || s?.key || "") : s).trim();
        const hasStar = rawName.includes("*");
        const name = rawName.replace(/\*/g, "").trim();
        return { name, key: name.toLowerCase(), hasStar };
      }).filter(s => Boolean(s.name));
      if (parsedNative.length > 0) {
        skillCategories.push({ category: "Eligible Skills", skills: parsedNative });
        eligibleSkills.push(...parsedNative.map(s => s.key));
      }
    }

    const skillSectionMatch = skillCategories.length === 0
      ? desc.match(/(?:following\s*skills[:\.]?)([\s\S]*?)(?:Gain\s*\d|If\s*you\s*take|Professions\s*with|Tenure|Starting\s*Wealth|$)/i)
      : null;
    if (skillSectionMatch) {
      const lines = skillSectionMatch[1].split(/[\n\r]+/);
      for (const line of lines) {
        const cleanLine = line.replace(/^[•\-\*]\s*/, "").trim();
        if (!cleanLine) continue;
        if (/^(gain\s*\d|if\s*you\s*take|professions\s*with|tenure|starting\s*wealth)/i.test(cleanLine)) continue;

        const parts = cleanLine.split(":");
        if (parts.length > 1) {
          const category = parts[0].trim();
          const rawList = parts[1];
          const categorySkills = rawList.split(",").map(s => {
            const rawName = s.trim();
            const hasStar = rawName.includes("*");
            const name = rawName.replace(/\*/g, "").trim();
            const key = name.toLowerCase();
            return { name, key, hasStar };
          }).filter(s => Boolean(s.name) && s.name.length < 40 && !/^(with|you\s*may|gain|choose)/i.test(s.name));

          if (categorySkills.length > 0) {
            skillCategories.push({ category, skills: categorySkills });
            eligibleSkills.push(...categorySkills.map(s => s.name.toLowerCase()));
          }
        } else {
          if (!/(?:with\s*this|you\s*may|put\s*up|points?\s*into|spend\s*on)/i.test(cleanLine)) {
            const skills = parts[0].split(",").map(s => {
              const rawName = s.trim();
              const hasStar = rawName.includes("*");
              const name = rawName.replace(/\*/g, "").trim();
              const key = name.toLowerCase();
              return { name, key, hasStar };
            }).filter(s => Boolean(s.name) && s.name.length < 40 && !/^(with|you\s*may|gain|choose)/i.test(s.name));

            if (skills.length > 0) {
              skillCategories.push({ category: "General", skills });
              eligibleSkills.push(...skills.map(s => s.name.toLowerCase()));
            }
          }
        }
      }
    }

    // Check official MythCraft BackgroundModel schema (system.occupation)
    if (!encouragedTag && item?.system?.occupation?.tag) {
      encouragedTag = String(item.system.occupation.tag).trim().toLowerCase();
    }
    if (!encouragedBonusSkill && item?.system?.occupation?.skill) {
      encouragedBonusSkill = String(item.system.occupation.skill).trim();
    }
    if (!encouragedBonusValue && item?.system?.occupation?.bonus !== undefined) {
      encouragedBonusValue = Number(item.system.occupation.bonus) || 2;
    }

    // Tag extraction fallback from description
    if (!encouragedTag) {
      const tagMatch = clean.match(/(?:professions?\s*with\s*the|with\s*the|taking\s*a\s*profession\s*with\s*the)\s*([a-zA-Z0-9_\-]+)\s*tag/i)
        || clean.match(/tag[:\s]+([a-zA-Z0-9_\-]+)/i)
        || clean.match(/([a-zA-Z0-9_\-]+)\s*tag/i);
      if (tagMatch) {
        encouragedTag = tagMatch[1].trim().toLowerCase();
      }
    }

    // Bonus extraction scoped to profession-synergy clause
    if (!encouragedBonusValue || !encouragedBonusSkill) {
      const profClauseMatch = clean.match(/(?:if\s+you\s+take[^.\n]*profession[^.\n]*|professions?\s+with\s+the[^.\n]*|taking\s+a\s+profession[^.\n]*)/i);
      const bonusScope = profClauseMatch ? profClauseMatch[0] : "";
      const bonusMatch = bonusScope
        ? (bonusScope.match(/(?:gain|receive)\s*(?:\+)?(\d+)\s*(?:points?\s*(?:in|to)?|to|in)?\s*([a-zA-Z\s]+?)(?:\s*skill|\s*\(|\.|\n|$)/i)
          || bonusScope.match(/\+(\d+)\s*([a-zA-Z\s]+?)(?:\s*skill|\.|\n|$)/i))
        : null;

      if (bonusMatch) {
        const candidateVal = parseInt(bonusMatch[1], 10);
        const candidateSkill = bonusMatch[2].replace(/attribute|point|wealth|sc|silver/gi, "").trim();
        const isGenericPoints = /^(?:skill|attribute|bonus)?\s*s?\s*(?:that|you|to|of)?$/i.test(candidateSkill) || !candidateSkill;
        if (candidateVal > 0 && candidateSkill && candidateSkill.length < 35 && !isGenericPoints) {
          if (!encouragedBonusValue) encouragedBonusValue = candidateVal;
          if (!encouragedBonusSkill) encouragedBonusSkill = candidateSkill;
        }
      }
    }

    if (!encouragedBonusValue && (encouragedTag || rawDesc.includes("@UUID") || clean.toLowerCase().includes("profession"))) {
      encouragedBonusValue = 2;
    }
    if (!encouragedBonusSkill && (encouragedTag || rawDesc.includes("@UUID") || clean.toLowerCase().includes("profession"))) {
      const profClause = clean.match(/(?:if\s+you\s+take[^.\n]*profession[^.\n]*|professions?\s+with\s+the[^.\n]*)/i)?.[0] || clean;
      const profClauseLower = profClause.toLowerCase();
      for (const sk of MYTHCRAFT_SKILLS) {
        if (profClauseLower.includes(sk)) {
          encouragedBonusSkill = sk.split(" ").map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
          break;
        }
      }
      if (!encouragedBonusSkill) encouragedBonusSkill = "Synergy Skill";
    }
  }

  // If canonical or custom background has skillPoints > 0 and no restricted skillCategories (e.g. Urchin), populate all skill categories
  if (skillCategories.length === 0 && (skillPoints > 0 || /any\s*skills?\s*(?:of\s*your\s*choice)?/i.test(desc))) {
    const starSkills = new Set([
      "alchemy", "brewing", "calligraphy", "carpentry", "cartography",
      "cobbling", "cooking", "glassblowing", "jeweling", "leatherworking",
      "masonry", "painting", "pottery", "smithing", "weaving", "woodcarving",
      "disguising", "forging", "lockpicking", "instrument", "vehicles", "vehicles [land]", "vehicles [water]", "medicine", "navigating"
    ]);

    for (const [catKey, skillNames] of Object.entries(MYTHCRAFT_SKILL_CATEGORIES)) {
      const catName = catKey.charAt(0).toUpperCase() + catKey.slice(1);
      const catSkills = skillNames.map(sk => {
        const cleanName = sk.replace(/\*/g, "").trim();
        const titleName = cleanName.split(" ").map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
        const key = cleanName.toLowerCase();
        const hasStar = starSkills.has(key);
        return { name: titleName, key, hasStar };
      });
      skillCategories.push({ category: catName, skills: catSkills });
      eligibleSkills.push(...catSkills.map(s => s.name.toLowerCase()));
    }
  }

  // Starting Wealth (prefer native BackgroundModel system.wealth for non-canon backgrounds)
  let wealthFormula = canon?.startingWealth?.formula || "5d20*2";
  let wealthAverage = canon?.startingWealth?.average || 104;
  let hasNativeWealth = false;
  if (!canon && item?.system?.wealth !== undefined && item?.system?.wealth !== null) {
    const w = item.system.wealth;
    if (typeof w === "object") {
      if (w.formula) {
        wealthFormula = String(w.formula).trim();
        hasNativeWealth = true;
      }
      if (Number.isFinite(Number(w.average ?? w.value)) && Number(w.average ?? w.value) > 0) {
        wealthAverage = Number(w.average ?? w.value);
        hasNativeWealth = true;
      }
    } else if (typeof w === "number" && Number.isFinite(w) && w > 0) {
      wealthAverage = w;
      wealthFormula = String(w);
      hasNativeWealth = true;
    } else if (typeof w === "string" && w.trim()) {
      wealthFormula = w.trim();
      hasNativeWealth = true;
    }
  }
  const wealthMatch = desc.match(/gain\s*(?:\[\[\s*\/r\s*)?([0-9d\*\+\-\s]+?)(?:\]\]\s*)?\s*sc\s*\(or\s*take\s*the\s*average[,\s]*(\d+)\s*sc\)/i);
  if (wealthMatch && !hasNativeWealth) {
    wealthFormula = wealthMatch[1].trim();
    wealthAverage = parseInt(wealthMatch[2], 10);
  }

  // Requirements / Prerequisites parsing
  const requirements = { raw: "", lineages: [], attributes: [] };
  const reqMatch = desc.match(/(?:prerequisites?|requirements?)\s*:\s*([^\n\r]+)/i);
  if (reqMatch) {
    const reqText = reqMatch[1].trim();
    requirements.raw = reqText;
    const attrAlias = {
      str: "str", strength: "str",
      dex: "dex", dexterity: "dex",
      end: "end", endurance: "end",
      awr: "awr", awareness: "awr",
      int: "int", intellect: "int",
      cha: "cha", charisma: "cha",
      lck: "lck", luck: "lck",
      cor: "cor", coordination: "cor",
    };
    const attrMatches = [...reqText.matchAll(/\b(str|strength|dex|dexterity|end|endurance|awr|awareness|int|intellect|cha|charisma|lck|luck|cor|coordination)\s*\+?(-?\d+)/gi)];
    for (const am of attrMatches) {
      const key = attrAlias[am[1].toLowerCase()];
      const min = parseInt(am[2], 10);
      if (key && Number.isFinite(min)) {
        requirements.attributes.push({ key, min, label: `${key.toUpperCase()} ${min >= 0 ? "+" : ""}${min}` });
      }
    }
    const linMatch = reqText.match(/(?:must\s+be\s+(?:a|an)\s+)?([a-zA-Z\-\s]+?)\s+lineage\b/i);
    if (linMatch) {
      const linParts = linMatch[1].split(/\s+or\s+|\s*,\s*/i).map(s => s.trim().toLowerCase()).filter(Boolean);
      requirements.lineages.push(...linParts);
    }
  }

  const uuidMatches = [...rawDesc.matchAll(/@UUID\[([^\]]+)\](?:\{([^}]+)\})?/gi)].map(m => ({
    uuid: m[1],
    name: (m[2] || "").trim(),
  }));

  const dualProfession = (item?.system?.professions === 2)
    || /choose\s*two\s*professions?/i.test(clean)
    || /may\s*select\s*two\s*professions?/i.test(clean)
    || /gains?\s*two\s*professions?/i.test(clean)
    || /select\s*(?:any\s*)?two\s*professions?/i.test(clean)
    || /two\s*profession\s*choices?/i.test(clean)
    || /knave/i.test(String(item?.name || ""));

  const hasNoProfession = !dualProfession && (
    (item?.system?.professions === 0)
    || /do\s*not\s*(?:get\s*to\s*)?select\s*(?:a\s*)?profession/i.test(clean)
    || (/no\s*professional\s*experience/i.test(clean) && !/two\s*professions?/i.test(clean))
    || /^urchin$/i.test(String(item?.name || "").trim())
  );

  let startingGear = [];
  const bgGearMatch = desc.match(/(?:gain|receive)\s*(?:the\s*following\s*gear|the\s*following\s*items|starting\s*gear|starting\s*equipment)[^:]*:\s*([\s\S]*?)(?:Each\s*time|Gain\s*\d|If\s*you\s*take|Professions?\s*with|Tenure|Starting\s*Wealth|$)/i)
    || desc.match(/(?:starting\s*(?:gear|equipment)[:\.]?)\s*([\s\S]*?)(?:Each\s*time|Gain\s*\d|If\s*you\s*take|Professions?\s*with|Tenure|Starting\s*Wealth|$)/i);
  if (bgGearMatch && !/skill\s*points?|skills?\s*with\s*the/i.test(bgGearMatch[0])) {
    startingGear = parseProfessionStartingGear(bgGearMatch[1]);
  }

  return {
    skillPoints,
    perSkillCap,
    defaultPerSkillCap: perSkillCap,
    taggedCaps,
    eligibleSkills: Array.from(new Set(eligibleSkills)),
    skillCategories,
    fixedSkills,
    startingGear,
    requirements,
    startingWealth: {
      formula: wealthFormula,
      average: wealthAverage,
    },
    encouragedProfessions: encouragedProfessionsLib || {
      tag: encouragedTag,
      bonusSkill: encouragedBonusSkill,
      bonusValue: encouragedBonusValue,
      rawProfessionUuids: uuidMatches,
    },
    hasNoProfession,
    dualProfession: canon?.dualProfession !== undefined ? canon.dualProfession : dualProfession,
  };
}

/* ─────────────────────────────────────────────────────────────────────────
 *  Text Parsing: Professions, Gear, Skills & Tenure
 * ──────────────────────────────────────────────────────────────────────── */

const WORD_TO_QTY = {
  one: 1, two: 2, three: 3, four: 4, five: 5,
  six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
};

/**
 * Parses a starting gear description string into structured equipment items with resolved quantities.
 * Handles nested parentheses, markdown links, compound containers, and word quantities.
 * @param {string} gearText
 * @returns {Array<{ name: string, quantity: number, raw: string }>}
 */
export function parseProfessionStartingGear(gearText) {
  if (!gearText || typeof gearText !== "string") return [];

  // 1. Strip markdown links: [label](url) -> label
  const cleaned = gearText.replace(/\[([^\]]+)\]\([^\)]+\)/g, "$1");

  // 2. Tokenize respecting parentheses & brackets (do not split commas inside parens)
  const tokens = [];
  let current = "";
  let parenDepth = 0;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (ch === "(" || ch === "[" || ch === "{") parenDepth++;
    else if (ch === ")" || ch === "]" || ch === "}") parenDepth = Math.max(0, parenDepth - 1);

    if ((ch === "," || ch === "\n" || ch === "\r") && parenDepth === 0) {
      const trimmed = current.trim();
      if (trimmed) tokens.push(trimmed);
      current = "";
    } else {
      current += ch;
    }
  }
  if (current.trim()) tokens.push(current.trim());

  // 3. Process tokens into structured items
  const startingGear = [];

  for (const rawToken of tokens) {
    const itemStr = rawToken.replace(/^[\*\-•]\s*/, "").replace(/[\.\*]+$/, "").trim();
    if (!itemStr) continue;

    // Check compound container entries like "Satchel and saddlebags" or "belt pouch and satchel"
    const andMatch = itemStr.match(/^(satchel|belt pouch|pouch|saddlebags)\s+and\s+(satchel|belt pouch|pouch|saddlebags)$/i);
    if (andMatch) {
      startingGear.push(parseSingleGearToken(andMatch[1].trim(), rawToken));
      startingGear.push(parseSingleGearToken(andMatch[2].trim(), rawToken));
      continue;
    }

    startingGear.push(parseSingleGearToken(itemStr, rawToken));
  }

  return startingGear;
}

function parseSingleGearToken(itemStr, rawToken) {
  let name = itemStr;
  let quantity = 1;

  // Pattern 1: "parchment (10)" or "rations (2)" or "candles (10)"
  const parenQtyMatch = name.match(/^([^\(]+?)\s*\(\s*(\d+)\s*\)$/);
  if (parenQtyMatch) {
    name = parenQtyMatch[1].trim();
    quantity = parseInt(parenQtyMatch[2], 10) || 1;
    return { name, quantity, raw: rawToken };
  }

  // Pattern 2: "two sets of clothes (noble)" or "two sets of clothes"
  const wordSetsMatch = name.match(/^(one|two|three|four|five|six|seven|eight|nine|ten|\d+)\s*sets?\s*of\s*(.+)$/i);
  if (wordSetsMatch) {
    const word = wordSetsMatch[1].toLowerCase();
    quantity = WORD_TO_QTY[word] || parseInt(word, 10) || 1;
    name = wordSetsMatch[2].trim();
    return { name, quantity, raw: rawToken };
  }

  // Pattern 3: "50 ft rope" -> "Rope (50 ft)"
  if (/^50\s*ft\s*rope$/i.test(name)) {
    return { name: "Rope (50 ft)", quantity: 1, raw: rawToken };
  }

  // Pattern 4: "wood- splitting axe" -> "Wood Splitter"
  if (/^wood[\-\s]+splitting\s*axe$/i.test(name)) {
    return { name: "Wood Splitter", quantity: 1, raw: rawToken };
  }

  return { name, quantity, raw: rawToken };
}

/**
 * Canonical MythCraft Professions Library (all 17 core professions).
 * Provides occupation tags, flavor description, Rank 1 benefit summary, fixed skill bonus,
 * choice skill options, and starting gear.
 */
export const PROFESSION_CANON_DATA = {
  "archivist": {
    name: "Archivist",
    tags: ["Academic"],
    description: "You are passionate about preserving the past and uncovering the secrets of the ages. Through weeks of research sifting through dusty tomes, you seek to expand your understanding of the world and bring new knowledge to light.",
    benefitTitle: "Academic Tenure",
    benefitSummary: "Rank 1: Given 8 hours of research at a well-resourced library, you can uncover any written information available to the public.",
    fixedSkills: [{ name: "History", value: 3 }],
    choiceSkills: {
      count: 3,
      value: 1,
      options: [
        "calligraphy", "cartography", "masonry", "painting", "pottery", "woodcarving",
        "empathy", "gossiping", "persuading",
        "arcana", "art", "astrology", "astronomy", "biology", "chemistry", "economics", "engineering", "geography", "law", "military", "politics", "religion",
        "appraising", "intuiting", "investigating", "perceiving",
      ],
    },
    startingGearText: "satchel, scroll case, gambeson armor, tool or kit (1), lantern, robes, clothes (simple), flask of oil, small collection of books and scrolls, rations (2), inkpot, quill pen, parchment (10), waterskin",
  },
  "barrister": {
    name: "Barrister",
    tags: ["Academic", "Aristocratic"],
    description: "Your studies of law and debate have made you an expert in mediation, selling your services as a lawyer, judge, or orator to ensure just and proper resolution of disputes through historical precedent and careful deliberation.",
    benefitTitle: "Mediation",
    benefitSummary: "Rank 1: While staying in a friendly settlement, you may sell your services as a lawyer or mediator to settle local disputes, earning 4d10 sc per week and +1 Goodwill at the end of each month.",
    fixedSkills: [{ name: "Persuading", value: 3 }],
    choiceSkills: {
      count: 3,
      value: 1,
      options: [
        "calligraphy", "cartography",
        "deceiving", "empathy", "intimidating", "leadership", "persuading",
        "economics", "history", "law", "medicine", "military", "politics", "religion",
        "appraising", "eavesdropping", "intuiting", "investigating", "perceiving",
        "savoir faire", "forging",
      ],
    },
    startingGearText: "backpack, scroll case, brigandine armor, tool or kit (1), clothes (noble), book of laws, gavel, parchment (10), inkpot, quill pen, flask, waterskin",
  },
  "blacksmith": {
    name: "Blacksmith",
    tags: ["Mercantile", "Militant"],
    description: "You work the forge with hammer and anvil, crafting and repairing weapons, armor, and ironwork with skilled hands and enduring strength.",
    benefitTitle: "Craftsperson",
    benefitSummary: "Rank 1: Repair a damaged weapon, shield, or armor set (1/Rest, 1 hour at a forge). Offer smithing services for 1 week to earn INT/Smithing check + 2d10 sc.",
    fixedSkills: [{ name: "Smithing", value: 3 }],
    choiceSkills: {
      count: 3,
      value: 1,
      options: [
        "applied force", "athletics",
        "alchemy", "carpentry", "jeweling", "leatherworking", "masonry", "woodcarving",
        "economics", "engineering", "military",
        "appraising", "perceiving",
        "forced march", "menacing",
      ],
    },
    startingGearText: "backpack, smith's tools, leather apron, brigandine armor, hammer, tongs, clothes (simple), rations (3), waterskin",
    pathSelectionRank: 3,
    paths: [
      { id: "weaponsmith", name: "Weaponsmith", summary: "Rank 3–5: Sharpen/reinforce weapons (+1/+2 damage), crafting discounts up to 50%, and forge a lifetime masterwork weapon." },
      { id: "armorsmith", name: "Armorsmith", summary: "Rank 3–5: Reinforce armor (+1 AR, +1 defense at Rank 5), crafting discounts up to 50%, and reduce STR req or speed penalty." },
      { id: "tradesmith", name: "Tradesmith", summary: "Rank 3–5: Commercial smithing with up to 75% material discounts, scaled weekly income (up to +15d10 sc), and local Goodwill." },
    ],
  },
  "charlatan": {
    name: "Charlatan",
    tags: ["Mercantile", "Underworld"],
    description: "You use your silver tongue and quick wit to deceive and manipulate others, moving from town to town to sell false remedies, perform illusions, or con unsuspecting marks out of their hard-earned coin.",
    benefitTitle: "Scam Business",
    benefitSummary: "Rank 1: You can create a fake identity with 1 hour of work. Once per day in a friendly settlement, you may run a scam to earn 2d20+20 sc (with a 20% base risk of exposure).",
    fixedSkills: [{ name: "Deceiving", value: 3 }],
    choiceSkills: {
      count: 3,
      value: 1,
      options: [
        "contorting",
        "empathy", "gossiping", "intimidating", "leadership", "persuading",
        "art", "economics", "history", "law", "medicine", "politics", "religion",
        "appraising", "intuiting", "investigating", "perceiving",
        "instrument", "savoir faire",
        "disguising", "forging", "lockpicking", "sleight of hand",
        "sneaking",
      ],
    },
    startingGearText: "pocketed cloak, gear to run your con of choice, small hand cart or prop-up stand, belt pouches (3), brigandine armor, tool or kit (1), clothes (fine)",
  },
  "clergy": {
    name: "Clergy",
    tags: ["Academic", "Religious"],
    description: "You are a member of the clergy in a religious order of your choosing, handling spiritual duties, preserving sacred texts, and maintaining your temple while deepening your understanding of your faith.",
    benefitTitle: "Called to Serve",
    benefitSummary: "Rank 1: Any religious center whose faith you share provides free food and shelter. Spending a week serving the poor in a friendly settlement grants +1 Goodwill.",
    fixedSkills: [{ name: "Religion", value: 3 }],
    choiceSkills: {
      count: 3,
      value: 1,
      options: [
        "alchemy", "brewing", "calligraphy", "cooking", "leatherworking", "painting", "weaving", "woodcarving",
        "deceiving", "empathy", "gossiping", "persuading",
        "arcana", "art", "economics", "geography", "history", "law", "medicine", "politics", "religion",
        "eavesdropping", "intuiting",
        "nature",
      ],
    },
    startingGearText: "backpack, scroll case, tool or kit (1), gambeson armor, quarterstaff, clothes (simple), clothes (fine), candles (10), religious icon, small collection of scrolls, incense, rations (2), waterskin",
    pathSelectionRank: 2,
    paths: [
      { id: "preacher", name: "Preacher", summary: "Rank 2–5: Inspire congregations, spread your faith through sermons, and build public Goodwill." },
      { id: "priest", name: "Priest", summary: "Rank 2–5: Lead temple rites, tend to the faithful, and hold formal clerical authority." },
      { id: "theologian", name: "Theologian", summary: "Rank 2–5: Study sacred scripture, religious history, and esoteric doctrine." },
    ],
  },
  "entertainer": {
    name: "Entertainer",
    tags: ["Aristocratic", "Mercantile"],
    description: "You are a master of creating beauty and inspiring emotion through your art—whether through paintings, sculptures, music, or performance—captivating audiences from royal courts to common taverns.",
    benefitTitle: "Developing Talent",
    benefitSummary: "Rank 1: Choose Artist (+3 to one Crafting skill; create art weekly for 1d10+20 sc) or Performer (+3 to Contorting, Dancing, Entertaining, Instrument, or Tumbling; perform weekly for 1d10+5 sc plus free room and board).",
    fixedSkills: [{ name: "Entertaining", value: 3 }],
    choiceSkills: {
      count: 3,
      value: 1,
      options: [
        "alchemy", "brewing", "calligraphy", "carpentry", "cartography", "cobbling", "cooking", "glassblowing", "jeweling", "leatherworking", "masonry", "painting", "pottery", "smithing", "weaving", "woodcarving",
        "gossiping", "persuading",
        "art", "geography", "history", "politics", "religion",
        "appraising", "intuiting", "perceiving",
        "dancing", "entertaining", "instrument", "savoir faire",
        "disguising", "forging",
      ],
    },
    startingGearText: "backpack, gambeson armor, tool or kit (1), clothes (fine), instruments (2), makeup (2), costumes/disguises (2), props such as juggling balls or a book of songs",
    pathSelectionRank: 1,
    paths: [
      {
        id: "artist",
        name: "Artist",
        summary: "Proficient in one artistic medium. Gain +3 Skill Points to one Crafting skill. Create one art piece weekly to sell for 1d10+20 sc.",
        fixedSkills: [],
        bonusSkillChoice: {
          count: 1,
          value: 3,
          label: "Artistic Medium (Crafting Skill)",
          options: [
            "Alchemy", "Brewing", "Calligraphy", "Carpentry", "Cartography",
            "Cobbling", "Cooking", "Glassblowing", "Jeweling", "Leatherworking",
            "Masonry", "Painting", "Pottery", "Smithing", "Weaving", "Woodcarving",
          ],
        },
        ranks: [
          { rank: 1, text: "Proficient in one artistic medium of your choice. Gain +3 Skill Points to one Crafting skill. Every week you may create one art piece to sell for 1d10+20 sc." },
          { rank: 2, text: "Choose a second artistic medium (+3 to a different Crafting skill). Given 1 hour in a friendly city, locate an artist's commune for free housing up to 1 week. Art pieces sell for 2d10+30 sc." },
          { rank: 3, text: "Gain +3 to both your Rank 1 and Rank 2 skills. Art pieces sell for 4d10+60 sc." },
          { rank: 4, text: "Specialize in one medium: gain +3 to either your Rank 1 or Rank 2 skill. Art pieces sell for 10d10+50 sc." },
          { rank: 5, text: "Artistic master of your Rank 4 medium (skill bonus maximized to +20). Art pieces sell for 20d10+100 sc. Once in your lifetime, spend 4 weeks to create a legendary work worth 2d10+200 dc." },
        ],
      },
      {
        id: "performer",
        name: "Performer",
        summary: "Proficient in one form of physical expression. Gain +3 to Contorting, Dancing, Entertaining, Instrument, or Tumbling. Perform weekly for 1d10+5 sc plus free room and board.",
        fixedSkills: [],
        bonusSkillChoice: {
          count: 1,
          value: 3,
          label: "Physical Expression Skill",
          options: ["Contorting", "Dancing", "Entertaining", "Instrument", "Tumbling"],
        },
        ranks: [
          { rank: 1, text: "Proficient in one form of physical expression. Gain +3 in Contorting, Dancing, Entertaining, Instrument, or Tumbling. Perform once per week in a local inn, tavern, or public space for 1d10+5 sc plus free room and board." },
          { rank: 2, text: "Choose a second different skill from Contorting, Dancing, Entertaining, Instrument, or Tumbling (+3). Performances earn 2d10+10 sc per week plus free room and board." },
          { rank: 3, text: "Gain a sponsor who can petition invitations to aristocratic or mercantile events (50% chance). Performances earn 4d10+20 sc per week." },
          { rank: 4, text: "Invitation chance increases to 75%. Gain +3 to any check using your Rank 1 and Rank 2 skills. Performances earn 8d10+40 sc per week and +1 Goodwill." },
          { rank: 5, text: "Celebrity in friendly settlements of your home region; attend aristocratic/mercantile events and secure audiences with NPCs of 4 or fewer profession ranks within 2 hours. Once per month, perform for +5 Goodwill and Charm ML 5 or lower attendees for 1 week. Earn 10d10+50 sc per week." },
        ],
      },
    ],
  },
  "guard": {
    name: "Guard",
    tags: ["Mercantile", "Militant"],
    description: "You are the first line of defense against danger and threats to the people and places you are sworn to protect—stationed at castle gates, patrolling city streets, or guarding convoys on dangerous roads.",
    benefitTitle: "Private Security",
    benefitSummary: "Rank 1: You guard a private location where you and up to five companions receive free food and lodging, and you earn up to 10 sc per week of guard duty.",
    fixedSkills: [{ name: "Perceiving", value: 3 }],
    choiceSkills: {
      count: 3,
      value: 1,
      options: [
        "applied force", "athletics", "sprinting",
        "intimidating",
        "economics", "geography", "history", "law", "medicine", "military", "politics",
        "eavesdropping", "intuiting", "investigating",
        "distance running", "forced march", "menacing",
        "animal handling", "dungeoneering", "sheltering",
      ],
    },
    startingGearText: "rucksack, spear, chainmail armor, clothes (simple), torch (10), deck of cards, manacles, insignia of rank, hooded lantern, flask of oil",
  },
  "honorable": {
    name: "Honorable",
    tags: ["Aristocratic"],
    description: "You are a member of the upper echelons of society, born into privilege with access to fine education, training, and resources, and looked upon as a symbol of your noble heritage.",
    benefitTitle: "Noble Title",
    benefitSummary: "Rank 1: You own an upper-class residence with up to five attendants, can secure an audience with most city officials within 3 days, and have a personal attendant.",
    fixedSkills: [{ name: "Intuiting", value: 3 }],
    choiceSkills: {
      count: 3,
      value: 1,
      options: [
        "calligraphy", "cartography", "jeweling", "painting", "weaving",
        "deceiving", "empathy", "gossiping", "intimidating", "persuading",
        "art", "economics", "geography", "history", "law", "military", "politics", "religion",
        "appraising", "eavesdropping", "perceiving",
        "dancing", "entertaining", "instrument",
      ],
    },
    startingGearText: "satchel, brigandine armor, tool or kit (1), two sets of clothes (noble), books (10), clothes (ceremonial), blank journal, quill pen, wineskin, signet ring, writ of status",
  },
  "inquisitor": {
    name: "Inquisitor",
    tags: ["Religious", "Militant"],
    description: "Entrusted by your faith to protect its interests in the mortal realm, you root out and destroy twisted fiends, undead abominations, and heretical cults wherever they hide.",
    benefitTitle: "Witchfinder",
    benefitSummary: "Rank 1: Spending a week in any settlement allows you to locate one hidden cult, dark ritual, or forbidden magic user if present.",
    fixedSkills: [{ name: "Investigating", value: 3 }],
    choiceSkills: {
      count: 3,
      value: 1,
      options: [
        "applied force", "athletics", "sprinting",
        "alchemy", "smithing", "woodcarving",
        "deceiving", "intimidating", "persuading",
        "arcana", "chemistry", "history", "medicine", "religion",
        "fortuity",
        "eavesdropping", "intuiting", "investigating", "perceiving",
        "distance running", "forced march",
        "disguising", "evading", "lockpicking",
        "dungeoneering", "sneaking", "tracking",
      ],
    },
    startingGearText: "traveler's pack, scale mail, clothes (fine), clothes (simple), signet ring, writ of religious authority, mess kit, rations (3), waterskin, manacles",
  },
  "knight": {
    name: "Knight",
    tags: ["Aristocratic", "Militant"],
    description: "You are a defender of the innocent and a champion of justice, roaming the lands in shining armor to right wrongs, vanquish evil, and uphold valor.",
    benefitTitle: "Coat of Arms",
    benefitSummary: "Rank 1: Once per week in a friendly settlement, you may make a DC 12 CHA/Persuading or AWR/Perceiving check to find citizens in need of quests, earning +1 Goodwill upon completion.",
    fixedSkills: [{ name: "Investigating", value: 3 }],
    choiceSkills: {
      count: 3,
      value: 1,
      options: [
        "applied force", "athletics", "sprinting",
        "leatherworking", "smithing", "weaving", "woodcarving",
        "empathy", "intimidating", "leadership", "persuading",
        "geography", "history", "law", "military", "politics", "religion",
        "intuiting", "perceiving",
        "instrument", "savoir faire",
        "forced march", "distance running",
        "animal handling",
      ],
    },
    startingGearText: "rucksack, one large blade, chainmail armor, signet ring, bedroll, mess kit, clothes (simple), embroidered hooded cloak, rations (5), torches (5), tinderbox, 50 ft rope, waterskin",
  },
  "nomad": {
    name: "Nomad",
    tags: ["Wanderer"],
    description: "Traveling from place to place with your tribe, you are self-sufficient and deeply connected to the land and its creatures, honed from a life of constant movement, tracking, and survival.",
    benefitTitle: "Gather No Moss",
    benefitSummary: "Rank 1: You can always locate food or water and know all roads in your home region, and you have a trained, loyal beast of burden steed.",
    fixedSkills: [{ name: "Sheltering", value: 3 }],
    choiceSkills: {
      count: 3,
      value: 1,
      options: [
        "applied force", "athletics", "sprinting",
        "alchemy", "brewing", "carpentry", "cartography", "cobbling", "cooking", "leatherworking", "masonry", "painting", "pottery", "smithing", "weaving", "woodcarving",
        "empathy", "gossiping", "intimidating", "leadership", "persuading",
        "art", "astrology", "astronomy", "geography", "history", "medicine", "religion", "vehicles [land]",
        "intuiting", "perceiving",
        "instrument", "entertaining",
        "distance running", "forced march",
        "animal handling", "dungeoneering", "foraging", "nature", "navigating", "sneaking", "tracking",
      ],
    },
    startingGearText: "Satchel and saddlebags, brigandine armor, tool or kit (1), clothes (simple), hooded cloak, bedroll, mess kit, rations (7), tinderbox, torches (5), waterskin, 50 ft rope",
    pathSelectionRank: 3,
    paths: [
      { id: "trader", name: "Trader", summary: "Rank 3–5: Specialize in caravan trade and cross-regional commerce." },
      { id: "entertainer", name: "Entertainer", summary: "Rank 3–5: Share songs, stories, and performances across settlements." },
      { id: "physician", name: "Physician", summary: "Rank 3–5: Provide field medicine and herbal remedies on the road." },
      { id: "charlatan", name: "Charlatan", summary: "Rank 3–5: Leverage transient identity for cons and schemes between towns." },
    ],
  },
  "physician": {
    name: "Physician",
    tags: ["Academic", "Religious"],
    description: "You are dedicated to healing the sick and alleviating suffering, having mastered medicine and scientific methods through years of study and practice to diagnose and treat ailments.",
    benefitTitle: "Treatment",
    benefitSummary: "Rank 1: Given two days at a well-resourced medical facility, you can make a DC 15 INT/Medicine check to cure one creature of a common disease.",
    fixedSkills: [{ name: "Medicine", value: 3 }],
    choiceSkills: {
      count: 3,
      value: 1,
      options: [
        "alchemy", "brewing", "woodcarving",
        "empathy", "leadership",
        "arcana", "biology", "chemistry", "history", "law",
        "appraising", "intuiting",
        "lockpicking", "sleight of hand",
        "animal handling", "nature",
      ],
    },
    startingGearText: "belt pouch and satchel, gambeson armor, tool or kit (1), clothes (simple), bandages (10), medicine (basic), rations (3), lamp, flask of oil, medicinal tome, ink, quill, waterskin",
    pathSelectionRank: 1,
    paths: [
      {
        id: "apothecary",
        name: "Apothecary",
        fixedSkills: [{ name: "Nature", value: 3 }],
        summary: "Gain +3 Nature and Herbalism (1/Rest): scrounge for medicinal flora/fauna outside urban areas via DC 15 AWR/Foraging, INT/Nature, or LUCK/Scavenging to gain 1 herbal tincture.",
      },
      {
        id: "field-surgeon",
        name: "Field Surgeon",
        fixedSkills: [],
        summary: "Specialize in emergency trauma care, battlefield triage, and rapid stabilization of severe physical injuries.",
      },
      {
        id: "medical-doctor",
        name: "Medical Doctor",
        fixedSkills: [],
        summary: "Specialize in clinical diagnosis and disease treatment. Given 2 days at a well-resourced medical facility, make a DC 15 INT/Medicine check to cure a common disease.",
      },
      {
        id: "veterinarian",
        name: "Veterinarian",
        fixedSkills: [{ name: "Animal Handling", value: 3 }],
        summary: "Gain +3 Animal Handling and specialize in treating beasts, monstrosities, and non-humanoid animal patients.",
      },
    ],
  },
  "pioneer": {
    name: "Pioneer",
    tags: ["Aristocratic", "Wanderer"],
    description: "Always pushing boundaries and charting new territories, you are a builder, farmer, and protector who carves out settlements in the frontier lands with resilience and resourcefulness.",
    benefitTitle: "Homestead",
    benefitSummary: "Rank 1: You own 20 acres of frontier land that sustains a household with food and water, with a residence for you and six companions.",
    fixedSkills: [{ name: "Cartography", value: 3 }],
    choiceSkills: {
      count: 3,
      value: 1,
      options: [
        "applied force", "athletics", "sprinting",
        "carpentry", "cartography", "cooking", "glassblowing", "jeweling", "leatherworking", "masonry", "pottery", "smithing", "weaving", "woodcarving",
        "empathy", "leadership", "persuading",
        "geography", "medicine", "vehicles [land]", "vehicles [water]",
        "scavenging",
        "intuiting", "perceiving",
        "distance running", "forced march",
        "animal handling", "foraging", "nature", "navigating", "sheltering", "sneaking", "tracking",
      ],
    },
    startingGearText: "Traveler's pack, wood- splitting axe, brigandine armor, tool or kit (1), clothes (simple), hooded cloak, two-person tent, mess kit, rations (7), torches (5), tinderbox, waterskin, 50 ft rope",
  },
  "sailor": {
    name: "Sailor",
    tags: ["Mercantile", "Underworld", "Wanderer"],
    description: "You have spent considerable time as an explorer, freebooter, pirate, or mariner and define your life by the sea, equally at home in a raging storm or a pleasant breeze.",
    benefitTitle: "Sea Legs",
    benefitSummary: "Rank 1: You can secure a position on a trading, privateer, pirate, or exploratory vessel and earn 10 sc per week working in a friendly port.",
    fixedSkills: [{ name: "Vehicles [water]", value: 3 }],
    choiceSkills: {
      count: 3,
      value: 1,
      options: [
        "balancing",
        "applied force", "athletics",
        "cartography", "cooking", "woodcarving",
        "intimidating", "leadership",
        "astrology", "astronomy", "geography", "economics", "medicine", "military",
        "fortuity", "scavenging",
        "intuiting", "perceiving",
        "instrument", "entertaining",
        "menacing",
        "evading", "sleight of hand",
        "nature", "navigating",
      ],
    },
    startingGearText: "rucksack, leather armor, tool or kit (1), clothes (simple), mess kit, rations (5), utensils, bowl, flask, 50 ft rope, compass",
  },
  "soldier": {
    name: "Soldier",
    tags: ["Militant"],
    description: "You are a proud and dedicated warrior serving with honor and discipline, always ready to put your life on the line in the name of duty and protection.",
    benefitTitle: "Military Ranking",
    benefitSummary: "Rank 1: As a low-ranking infantry member, you receive free food and lodging wherever your military maintains a presence, plus a stipend of 5 sc per week.",
    fixedSkills: [{ name: "Distance Running", value: 3 }],
    choiceSkills: {
      count: 3,
      value: 1,
      options: [
        "balancing",
        "applied force", "athletics", "sprinting",
        "carpentry", "leatherworking", "smithing", "woodcarving",
        "gossiping", "intimidating", "leadership",
        "geography", "history", "law", "medicine", "military", "politics", "religion", "vehicles [land]",
        "intuiting", "perceiving",
        "forced march", "menacing",
        "animal handling", "dungeoneering", "nature", "navigating",
      ],
    },
    startingGearText: "rucksack, spear, chainmail armor, clothes (simple), torches (5), flask, bedroll, flint & steel, insignia of rank, rations (7), waterskin, bandages (2), 50 ft rope",
  },
  "thief": {
    name: "Thief",
    tags: ["Underworld"],
    description: "You use your agility and cunning to steal from the wealthy and powerful, thriving in the shadows and slipping in and out of buildings and alleyways undetected.",
    benefitTitle: "Second Story Work",
    benefitSummary: "Rank 1: Given one day of thieving in a medium or large settlement, you earn 2d10 sc (with a cumulative 10% discovery risk per day each month).",
    fixedSkills: [{ name: "Evading", value: 3 }],
    choiceSkills: {
      count: 3,
      value: 1,
      options: [
        "balancing", "contorting", "tumbling",
        "athletics", "sprinting",
        "jeweling", "painting", "pottery", "weaving", "woodcarving",
        "deceiving", "empathy", "gossiping", "intimidating",
        "art", "economics", "geography", "history", "law", "politics",
        "fortuity",
        "appraising", "eavesdropping", "intuiting", "investigating", "perceiving",
        "entertaining", "savoir faire",
        "distance running",
        "disguising", "forging", "lockpicking", "sleight of hand",
        "dungeoneering", "sneaking",
      ],
    },
    startingGearText: "daggers (4), pocketed cloak, belt pouches (3), brigandine armor, tool or kit (1), hooded lantern, flask of oil, tinderbox, clothes (simple), rations (2), 50 ft rope, crowbar, waterskin",
  },
  "thug": {
    name: "Thug",
    tags: ["Underworld", "Militant"],
    description: "No stranger to the brutal struggle of urban life outside the law, you claim your territory through brute force, intimidation, cunning, and strength.",
    benefitTitle: "Gang Leader",
    benefitSummary: "Rank 1: You claim one city block of territory whose businesses pay you 3d10+30 sc per week, and you can recruit up to three ML 2 or lower henchmen.",
    fixedSkills: [{ name: "Evading", value: 3 }],
    choiceSkills: {
      count: 3,
      value: 1,
      options: [
        "balancing",
        "applied force", "athletics", "sprinting",
        "deceiving", "intimidating",
        "fortuity", "scavenging",
        "appraising", "eavesdropping", "intuiting", "investigating", "perceiving",
        "distance running", "forced march", "menacing",
        "disguising", "evading", "forging", "lockpicking", "sleight of hand",
        "dungeoneering", "navigating", "sneaking", "tracking",
      ],
    },
    startingGearText: "backpack, hooded lantern, flask of oil, tool or kit (1), clothes (simple), tinderbox, brass knuckles, brigandine armor, 50 ft rope, manacles, rations (2), torches (2)",
  },
  "trader": {
    name: "Trader",
    tags: ["Mercantile"],
    description: "Constantly on the move in search of new markets and opportunities, you use a keen eye for profit and skilled negotiation to buy low, sell high, and grow your wealth and influence.",
    benefitTitle: "Network",
    benefitSummary: "Rank 1: Given one week of business dealings in a marketplace, you may engage in skillful trade to earn 2d10+20 sc.",
    fixedSkills: [{ name: "Savoir Faire", value: 3 }],
    choiceSkills: {
      count: 3,
      value: 1,
      options: [
        "alchemy", "brewing", "calligraphy", "carpentry", "cartography", "cobbling", "cooking", "glassblowing", "jeweling", "leatherworking", "masonry", "painting", "pottery", "smithing", "weaving", "woodcarving",
        "deceiving", "empathy", "gossiping", "persuading",
        "art", "economics", "history", "law", "medicine", "politics", "vehicles [land]", "vehicles [water]",
        "appraising", "intuiting", "perceiving",
        "animal handling",
      ],
    },
    startingGearText: "traveler's pack, hanging lantern rod, gambeson armor, tool or kit (1), clothes (fine), blanket, bedroll, folding chair, scales, various pouches and bottles, magnifying lens, bolt of fabric (silk), spices (exotic)",
  },
};

/**
 * Parses profession items for occupation tags, description, rank 1 benefit, starting gear, skills, and tenure rank items.
 * Uses PROFESSION_CANON_DATA first with intelligent fallback parsing for homebrew professions.
 * @param {Item} item
 * @returns {{ name: string, tags: Array<string>, description: string, benefitTitle: string, benefitSummary: string, startingGear: Array<{ name: string, quantity: number, raw: string }>, fixedSkills: Array<{ name: string, value: number }>, choiceSkills: { count: number, value: number, options: Array<string> }, tenureUuids: Array<{ uuid: string, label: string, rank: number }> }}
 */
export function parseProfessionData(item) {
  const desc = descriptionText(item);
  const rawName = String(item?.name || "").trim();
  const profKey = rawName.toLowerCase().replace(/\s*profession$/i, "").trim();
  const canon = PROFESSION_CANON_DATA[profKey] || null;

  // 1. Starting Gear List
  let startingGear = [];
  if (canon?.startingGearText) {
    startingGear = parseProfessionStartingGear(canon.startingGearText);
  } else {
    const gearMatch = desc.match(/(?:gain|receive)\s*(?:the\s*following\s*gear|the\s*following\s*items|starting\s*gear|starting\s*equipment)(?:,\s*in\s*addition\s*to\s*[^:]+)?\s*:\s*([\s\S]*?)(?:Skills|Each\s*time|Gain\s*\+?\d|Tenure|When\s*you\s*become|Starting\s*Wealth|At\s*1st\s*Level|\.\s*(?:Gain|Each|Tenure|When)|$)/i);
    if (gearMatch) {
      startingGear = parseProfessionStartingGear(gearMatch[1]);
    }
  }

  // 2. Fixed and Choice Skills
  let fixedSkills = canon?.fixedSkills ? canon.fixedSkills.map(s => ({ ...s })) : [];
  let choiceCount = canon?.choiceSkills?.count ?? 0;
  let choiceValue = canon?.choiceSkills?.value ?? 1;
  let validChoiceOptions = canon?.choiceSkills?.options ? [...canon.choiceSkills.options] : [];

  if (!canon) {
    const fixedMatch = desc.match(/gain\s*\+?(\d+)\s*([a-zA-Z\*\[\]\s]+?)(?:,?\s*and\s*\+?(\d+)\s*in\s*([a-zA-Z0-9]+)\s*of\s*the\s*following\s*skills|\.\s*Each\s*time|\.)/i);
    if (fixedMatch) {
      const cleanFixedName = fixedMatch[2].replace(/\*/g, "").replace(/\s*\[choose\s+[^\]]+\]/i, "").trim();
      fixedSkills.push({
        name: cleanFixedName,
        value: parseInt(fixedMatch[1], 10),
      });
    }

    const choiceOptions = [];
    const choiceMatch = desc.match(/(?:and\s*|\bgain\s*)\+?(\d+)\s*in\s*(one|two|three|four|five|\d+)\s*of\s*the\s*following\s*skills[:\.]?([\s\S]*?)(?:Unlike|Tenure|Mediation|Scam\s*Business|Called\s*to\s*Serve|Developing\s*Talent|Private\s*Security|Noble\s*Title|Witchfinder|Coat\s*of\s*Arms|Gather\s*No\s*Moss|Treatment|Homestead|Sea\s*Legs|Military\s*Ranking|Second\s*Story\s*Work|Gang\s*Leader|Network|Rank|$)/i);
    if (choiceMatch) {
      choiceValue = parseInt(choiceMatch[1], 10);
      const wordMap = { one: 1, two: 2, three: 3, four: 4, five: 5 };
      choiceCount = wordMap[choiceMatch[2].toLowerCase()] || parseInt(choiceMatch[2], 10) || 1;

      const lines = choiceMatch[3].split(/[\n\r]+/);
      for (const line of lines) {
        const clean = line.replace(/^[•\-\*]\s*/, "").trim();
        if (!clean || clean.endsWith(":")) continue;
        const parts = clean.split(":");
        const rawList = parts.length > 1 ? parts[1] : parts[0];
        const skills = rawList.split(",").map(s => s.trim().replace(/[\.\*]+$/, "").replace(/\*/g, "").trim().toLowerCase()).filter(Boolean);
        choiceOptions.push(...skills);
      }
    }

    for (const s of choiceOptions) {
      const norm = s.toLowerCase().replace(/[\.\*]+$/, "").replace(/\s*\[choose\s+[^\]]+\]/i, "").replace(/\s+of\s*\[choose\s+[^\]]+\]/i, "").trim();
      if (MYTHCRAFT_SKILLS.has(norm)) {
        validChoiceOptions.push(norm);
      } else {
        const match = Array.from(MYTHCRAFT_SKILLS).find(k => norm.startsWith(k) || k.startsWith(norm.split("[")[0].trim()));
        if (match) validChoiceOptions.push(match);
      }
    }
  }

  // 3. Occupation Tags, Flavor Description, and Benefit Info
  let tags = canon?.tags ? [...canon.tags] : [];
  if (tags.length === 0) {
    const tagMatch = desc.match(/Occupation\s*Tags?\s*:\s*([^\n\r]+)/i);
    if (tagMatch) {
      tags = tagMatch[1].split(",").map(t => t.trim()).filter(Boolean);
    }
  }

  let description = canon?.description || "";
  if (!description) {
    const descMatch = desc.match(/Occupation\s*Tags?\s*:\s*[^\n\r]+[\n\r]+([\s\S]*?)(?=Starting\s*Equipment|Skills|$)/i);
    if (descMatch) {
      description = descMatch[1].replace(/\s+/g, " ").trim();
    }
  }

  const benefitTitle = canon?.benefitTitle || "Profession Benefit";
  const benefitSummary = canon?.benefitSummary || "";

  // 4. Tenure Items UUIDs
  const tenureUuids = [];
  const tenureMatches = [...desc.matchAll(/@UUID\[([^\]]+)\]\{([^}]+)\}/gi)];
  let rankCounter = 1;
  for (const m of tenureMatches) {
    tenureUuids.push({
      uuid: m[1],
      label: m[2],
      rank: rankCounter++,
    });
  }

  return {
    name: canon?.name || rawName.replace(/\s*profession$/i, "").trim(),
    tags,
    description,
    benefitTitle,
    benefitSummary,
    startingGear,
    fixedSkills,
    choiceSkills: {
      count: choiceCount,
      value: choiceValue,
      options: Array.from(new Set(validChoiceOptions)),
    },
    tenureUuids,
    pathSelectionRank: canon?.pathSelectionRank ?? null,
    paths: canon?.paths ? canon.paths.map(p => ({ ...p })) : [],
  };
}

/**
 * Builds a clean virtual Profession document from PROFESSION_CANON_DATA for professions
 * not yet present in the world's BOPs compendium.
 * @param {string} profKey
 * @param {string} [itemType="profession"]
 * @returns {object|null}
 */
export function buildCanonicalProfessionDoc(profKey, itemType = "profession") {
  const key = String(profKey || "").toLowerCase().replace(/\s*profession$/i, "").trim();
  const canon = PROFESSION_CANON_DATA[key];
  if (!canon) return null;

  const tagsLine = canon.tags?.length ? `<p><strong>Occupation Tags:</strong> ${canon.tags.join(", ")}</p>` : "";
  const descLine = canon.description ? `<p>${canon.description}</p>` : "";
  const benefitLine = canon.benefitSummary
    ? `<p><strong>${canon.benefitTitle || "Profession Benefit"}:</strong> ${canon.benefitSummary}</p>`
    : "";
  const gearLine = canon.startingGearText
    ? `<p><strong>Starting Equipment:</strong> ${canon.startingGearText}</p>`
    : "";

  const htmlDesc = `${tagsLine}${descLine}${benefitLine}${gearLine}`;
  const img = "icons/svg/book.svg";
  const tags = Array.isArray(canon.tags) ? [...canon.tags] : [];

  return {
    id: `canon-prof-${key}`,
    _id: `canon-prof-${key}`,
    name: canon.name,
    type: itemType,
    img,
    system: {
      description: { value: htmlDesc },
      tags,
    },
    _isVirtualCanon: true,
    toObject() {
      return {
        name: canon.name,
        type: itemType,
        img,
        system: {
          description: { value: htmlDesc },
          tags: [...tags],
        },
        flags: {
          "mythcraft-essence-sheet": {
            canonicalProfessionKey: key,
          },
        },
      };
    },
  };
}

/* ─────────────────────────────────────────────────────────────────────────
 *  Canonical Magic Entry Talents & Helpers
 * ──────────────────────────────────────────────────────────────────────── */

export const MAGIC_ENTRY_TALENTS = {
  arcane: "Student of the Arcane",
  divine: "Disciple of the Divine",
  occult: "Initiate of the Occult",
  primal: "Warden of the Primal",
  psionic: "Adept of the Psionic",
};

export const MAGIC_ENTRY_BY_NAME = {
  "student of the arcane": "arcane",
  "disciple of the divine": "divine",
  "initiate of the occult": "occult",
  "warden of the primal": "primal",
  "adept of the psionic": "psionic",
};

/**
 * Determines the magic discipline for a talent item, if any.
 * @param {Item|object} talent
 * @returns {string|null} "arcane" | "divine" | "occult" | "primal" | "psionic" | null
 */
export function getMagicDiscipline(talent) {
  if (!talent) return null;
  const rawName = String(talent.name || "").trim().toLowerCase();
  const normName = normalizeTalentName(rawName);

  // 1. Check direct canonical magic entry talent names
  if (MAGIC_ENTRY_BY_NAME[rawName] || MAGIC_ENTRY_BY_NAME[normName]) {
    return MAGIC_ENTRY_BY_NAME[rawName] || MAGIC_ENTRY_BY_NAME[normName];
  }

  // 2. Check canonical talent lookup
  const canonical = NORMALIZED_CANONICAL_TALENTS[normName] || CANONICAL_TALENTS[rawName];
  if (canonical && canonical.category === "magic") {
    return canonical.parent.toLowerCase();
  }

  // 3. Check folder chain
  const chain = (talent._folderChain || getDocumentFolderChain(talent) || []).map(f => String(f).toLowerCase());
  for (const f of chain) {
    const clean = f.replace(/^\d+\.\s*/, "").replace(/\s*(track|stack|talents?)$/i, "").trim();
    if (MAGIC_ENTRY_TALENTS[clean]) return clean;
    if (DISCIPLINE_TO_MAGIC[clean]) return DISCIPLINE_TO_MAGIC[clean].toLowerCase();
  }

  // 4. Check tags
  const tags = (Array.isArray(talent.system?.tags) ? talent.system.tags : []).map(t =>
    String(t?.name || t?.label || t).toLowerCase()
  );
  for (const tag of tags) {
    if (MAGIC_ENTRY_TALENTS[tag]) return tag;
    if (DISCIPLINE_TO_MAGIC[tag]) return DISCIPLINE_TO_MAGIC[tag].toLowerCase();
  }

  // 5. Check magicSource or category
  const src = String(talent.system?.magicSource || "").toLowerCase();
  for (const mag of Object.keys(MAGIC_ENTRY_TALENTS)) {
    if (src.includes(mag)) return mag;
  }

  // 6. Check custom category
  if (talent._customCategory === "magic" && talent._customParent) {
    const parent = talent._customParent.toLowerCase();
    if (MAGIC_ENTRY_TALENTS[parent]) return parent;
  }

  // 7. Check compendium pack metadata or category
  if (talent._compCategory === "magic") {
    for (const mag of Object.keys(MAGIC_ENTRY_TALENTS)) {
      if (chain.some(f => f.includes(mag)) || tags.some(t => t.includes(mag))) return mag;
    }
  }

  return null;
}

/* ─────────────────────────────────────────────────────────────────────────
 *  Text Parsing: Talents, Prerequisites & Incompatibilities
 * ──────────────────────────────────────────────────────────────────────── */

/**
 * Parses talent items for prerequisites, incompatibilities, Magic Power, SP, and extra stack talents.
 * @param {Item} item
 * @returns {{ prerequisites: Array<string>, incompatibilities: Array<string>, isMagicEntry: boolean, spBonus: number, magicPowerBonus: number, magicAttribute: string, extraStackTalents: number, magicStackTag: string }}
 */
export function parseTalentData(item) {
  const desc = descriptionText(item);
  const itemName = String(item?.name || "").trim();
  const itemNorm = normalizeTalentName(itemName);
  const libEntry = getTalentLibraryEntry(item);
  const isCanonicalEntry = Boolean(
    libEntry?.isEntry && libEntry?.category === "magic"
    || MAGIC_ENTRY_BY_NAME[itemName.toLowerCase()]
    || MAGIC_ENTRY_BY_NAME[itemNorm]
  );

  // 1. Prerequisites
  const prerequisites = [];
  const prereqChoiceGroups = [];
  if (libEntry?.prerequisiteRules?.requiredTalents?.length) {
    // Canonical groups: { type: "talent", mode: "all"|"any", talents: [...] }
    for (const grp of libEntry.prerequisiteRules.requiredTalents) {
      if (typeof grp === "string") {
        const cleanOr = grp.replace(/\bor(?=[A-Z])/gi, "or ");
        if (/\s+or\s+/i.test(cleanOr)) {
          prereqChoiceGroups.push(cleanOr.split(/\s+or\s+/i).map(s => s.trim()).filter(Boolean));
        } else {
          prerequisites.push(grp);
        }
        continue;
      }
      const rawNames = (Array.isArray(grp?.talents) ? grp.talents : []).map(n => String(n).trim()).filter(Boolean);
      if (!rawNames.length) continue;
      const names = [];
      for (const rn of rawNames) {
        const cleanOr = rn.replace(/\bor(?=[A-Z])/gi, "or ");
        if (/\s+or\s+/i.test(cleanOr)) {
          prereqChoiceGroups.push(cleanOr.split(/\s+or\s+/i).map(s => s.trim()).filter(Boolean));
        } else {
          names.push(cleanOr);
        }
      }
      if (grp.mode === "any" && names.length > 1) {
        prereqChoiceGroups.push(names);
      } else {
        prerequisites.push(...names);
      }
    }
  } else {
    const prereqMatch = desc.match(/prerequisites?[:\s]+([^\n\r\.\<]+)/i);
    if (prereqMatch) {
      const raw = prereqMatch[1].replace(/@UUID\[[^\]]+\]\{([^}]+)\}/gi, "$1");
      prerequisites.push(...raw.split(/,|and/).map(s => s.trim()).filter(Boolean));
    }
  }

  // 2. Incompatible
  const incompatibilities = [];
  if (libEntry?.prerequisiteRules?.incompatibleTalents?.length) {
    for (const inc of libEntry.prerequisiteRules.incompatibleTalents) {
      if (typeof inc === "string") incompatibilities.push(inc);
      else if (Array.isArray(inc?.talents)) incompatibilities.push(...inc.talents.map(String));
      else if (inc?.name || inc?.talentName) incompatibilities.push(String(inc.name || inc.talentName));
    }
  } else {
    const incompMatch = desc.match(/incompatible[:\s]+([^\n\r\.\<]+)/i);
    if (incompMatch) {
      const raw = incompMatch[1].replace(/@UUID\[[^\]]+\]\{([^}]+)\}/gi, "$1");
      incompatibilities.push(...raw.split(/,|and/).map(s => s.trim()).filter(Boolean));
    }
  }

  // 3. Magic Entry & Benefits
  const isMagicEntry = isCanonicalEntry || /fundamental\s*wellspring|achieved\s*attunation|first\s*magic\s*entry\s*talent/i.test(desc);
  let spBonus = 0;
  let magicPowerBonus = 0;
  let magicAttribute = "int";
  let extraStackTalents = 0;
  let magicStackTag = "";

  const spMatch = desc.match(/(?:gain|grants?)\s*\+?(\d+)\s*(?:spell|sell)?\s*(?:points?|sp)/i);
  if (spMatch) spBonus = parseInt(spMatch[1], 10);
  if (isMagicEntry && !spBonus) spBonus = 10;

  const powerMatch = desc.match(/(?:gain|grants?)\s*\+?(\d+)\s*([a-zA-Z]+)?\s*power/i);
  if (powerMatch) {
    magicPowerBonus = parseInt(powerMatch[1], 10);
    if (powerMatch[2]) magicStackTag = powerMatch[2].toLowerCase().replace(/\s*magic\s*$/i, "").trim();
  }
  if (isMagicEntry && !magicPowerBonus) magicPowerBonus = 1;

  const attrMatch = desc.match(/magic\s*attribute\s*is\s*([a-zA-Z]+)/i);
  if (attrMatch) magicAttribute = attrMatch[1].toLowerCase();

  // Check canonical grantedTalents first for pick_from_track
  if (Array.isArray(libEntry?.grantedTalents)) {
    for (const grant of libEntry.grantedTalents) {
      if (grant.type === "pick_from_track" && grant.track) {
        const trackClean = String(grant.track).replace(/\s*(?:magic\s*)?(?:track|stack)\s*$/i, "").trim().toLowerCase();
        if (["arcane", "divine", "occult", "primal", "psionic"].includes(trackClean)) {
          extraStackTalents = Math.max(extraStackTalents, Number(grant.count) || 2);
          magicStackTag = trackClean;
        }
      }
    }
  }

  if (!extraStackTalents) {
    const extraTalentsMatch = desc.match(/gain\s*(two|three|four|\d+)\s*talents?\s*from\s*the\s*([a-zA-Z\s]+)\s*stack/i);
    if (extraTalentsMatch) {
      const wordMap = { two: 2, three: 3, four: 4 };
      extraStackTalents = wordMap[extraTalentsMatch[1].toLowerCase()] || parseInt(extraTalentsMatch[1], 10) || 2;
      magicStackTag = extraTalentsMatch[2].replace(/\s*magic\s*$/i, "").trim().toLowerCase();
    }
  }
  if (isMagicEntry && !extraStackTalents) {
    extraStackTalents = 2;
  }
  if (isCanonicalEntry && !magicStackTag) {
    magicStackTag = MAGIC_ENTRY_BY_NAME[itemName.toLowerCase()] || MAGIC_ENTRY_BY_NAME[itemNorm] || (libEntry?.class ? libEntry.class.toLowerCase() : "");
  }

  return {
    canonicalId: libEntry?.id || null,
    prerequisites,
    prerequisiteRules: libEntry?.prerequisiteRules || null,
    prereqChoiceGroups,
    incompatibilities,
    repeatable: Boolean(libEntry?.repeatable || /repeatable/i.test(desc)),
    tags: Array.isArray(libEntry?.tags) ? libEntry.tags : [],
    grantedTalents: Array.isArray(libEntry?.grantedTalents) ? libEntry.grantedTalents : [],
    automatable: Boolean(libEntry?.automatable),
    activeEffects: Array.isArray(libEntry?.activeEffects) ? libEntry.activeEffects : [],
    isMagicEntry,
    spBonus,
    magicPowerBonus,
    magicAttribute,
    extraStackTalents,
    magicStackTag,
  };
}

/**
 * Checks whether an actor meets all prerequisites and has no incompatible talents for a given talent.
 * @param {Item} talent
 * @param {Array<Item|string>} actorTalents - Array of owned talent items or talent names
 * @param {object} [options={}]
 * @param {number|null} [options.effectiveLevel=null] - Target character level when advancing
 * @returns {{ isAvailable: boolean, missingPrereqs: Array<string>, conflictingTalents: Array<string> }}
 */
export function checkTalentAvailability(talent, actorTalents = [], { effectiveLevel = null, attributes = null } = {}) {
  const data = parseTalentData(talent);
  const ownedNames = new Set();
  for (const t of actorTalents) {
    const raw = typeof t === "string" ? t : t.name;
    if (!raw) continue;
    ownedNames.add(raw.toLowerCase().trim());
    const norm = normalizeTalentName(raw);
    ownedNames.add(norm);
    const arabic = norm.replace(/\b(i|ii|iii|iv|v|vi|vii|viii|ix|x)\b/g, (m) => {
      const rMap = { i: "1", ii: "2", iii: "3", iv: "4", v: "5", vi: "6", vii: "7", viii: "8", ix: "9", x: "10" };
      return rMap[m] || m;
    });
    ownedNames.add(arabic);
  }

  const resolvedAttrs = attributes || (
    typeof actorTalents[0] === "object" && actorTalents[0]?.parent?.system?.attributes
      ? actorTalents[0].parent.system.attributes
      : null
  );
  const getAttrScore = (k) => {
    if (!resolvedAttrs) return null;
    const alt = k === "luck" ? "lck" : k === "lck" ? "luck" : k;
    const raw = resolvedAttrs[k] ?? resolvedAttrs[alt];
    if (raw === undefined || raw === null) return 0;
    return typeof raw === "object" && "value" in raw ? Number(raw.value) || 0 : Number(raw) || 0;
  };
  const attrAliasMap = {
    str: "str", strength: "str",
    dex: "dex", dexterity: "dex",
    end: "end", endurance: "end",
    awr: "awr", awareness: "awr",
    int: "int", intellect: "int",
    cha: "cha", charisma: "cha",
    lck: "lck", luck: "lck",
    cor: "cor", coordination: "cor",
    san: "san", sanity: "san",
  };

  const missingPrereqs = [];
  const rules = data.prerequisiteRules;
  const actorLevel = effectiveLevel ?? (
    typeof actorTalents[0] === "object" && actorTalents[0]?.parent?.system?.level
      ? Number(actorTalents[0].parent.system.level)
      : null
  );

  // Magic Entry Prerequisite Check:
  // Any talent in a magic discipline requires that discipline's Magic Entry talent unless it is the entry talent itself.
  const magicDiscipline = getMagicDiscipline(talent);
  if (magicDiscipline && !data.isMagicEntry) {
    const requiredEntry = MAGIC_ENTRY_TALENTS[magicDiscipline];
    if (requiredEntry) {
      const entryClean = requiredEntry.toLowerCase().trim();
      const entryNorm = normalizeTalentName(requiredEntry);
      if (!ownedNames.has(entryClean) && !ownedNames.has(entryNorm)) {
        missingPrereqs.push(requiredEntry);
      }
    }
  }

  // Canonical structured prerequisite rules check (if present)
  if (rules) {
    if (rules.minLevel !== null && rules.minLevel !== undefined && actorLevel !== null && actorLevel < Number(rules.minLevel)) {
      missingPrereqs.push(`Character Level ${rules.minLevel}`);
    }
    if (rules.maxLevel !== null && rules.maxLevel !== undefined && actorLevel !== null && actorLevel > Number(rules.maxLevel)) {
      missingPrereqs.push(`Character Level ${rules.maxLevel} or lower`);
    }
    if (rules.minAttributes && resolvedAttrs) {
      const attrReqs = Array.isArray(rules.minAttributes)
        ? rules.minAttributes.map(a => [a?.attr, a?.value])
        : Object.entries(rules.minAttributes);
      for (const [rawKey, reqVal] of attrReqs) {
        if (!rawKey) continue;
        const attrKey = attrAliasMap[String(rawKey).toLowerCase()] || String(rawKey).toLowerCase();
        const curVal = getAttrScore(attrKey);
        const label = `${attrKey.toUpperCase()} ${reqVal}`;
        if (curVal !== null && curVal < Number(reqVal) && !missingPrereqs.includes(label)) {
          missingPrereqs.push(label);
        }
      }
    }
    const choiceGroups = [
      ...(Array.isArray(rules.choiceGroups) ? rules.choiceGroups : []),
      ...(data.prereqChoiceGroups || []),
    ];
    if (choiceGroups.length) {
      for (const group of choiceGroups) {
        if (!Array.isArray(group) || group.length === 0) continue;
        const satisfied = group.some((opt) => {
          const clean = String(opt).toLowerCase().trim();
          const norm = normalizeTalentName(opt);
          const arabic = norm.replace(/\b(i|ii|iii|iv|v|vi|vii|viii|ix|x)\b/g, (m) => {
            const rMap = { i: "1", ii: "2", iii: "3", iv: "4", v: "5", vi: "6", vii: "7", viii: "8", ix: "9", x: "10" };
            return rMap[m] || m;
          });
          return ownedNames.has(clean) || ownedNames.has(norm) || ownedNames.has(arabic);
        });
        if (!satisfied) {
          missingPrereqs.push(group.join(" or "));
        }
      }
    }
  }

  for (const rawP of data.prerequisites) {
    const p = String(rawP ?? "");
    const clean = p.toLowerCase().trim();
    const norm = normalizeTalentName(p);
    const arabic = norm.replace(/\b(i|ii|iii|iv|v|vi|vii|viii|ix|x)\b/g, (m) => {
      const rMap = { i: "1", ii: "2", iii: "3", iv: "4", v: "5", vi: "6", vii: "7", viii: "8", ix: "9", x: "10" };
      return rMap[m] || m;
    });

    // Check if prerequisite is an "OR" choice (e.g. "Cleric Entry or Vessel Entry")
    const cleanedPrereq = p.replace(/([a-z])or([A-Z])/g, "$1 or $2");
    if (/\s+or\s+/i.test(cleanedPrereq)) {
      const orParts = cleanedPrereq.split(/\s+or\s+/i).map(s => s.trim()).filter(Boolean);
      const anySatisfied = orParts.some(part => {
        const pClean = part.toLowerCase().trim();
        const pNorm = normalizeTalentName(part);
        return ownedNames.has(pClean) || ownedNames.has(pNorm);
      });
      if (anySatisfied) continue;
    }

    // Ignore descriptive/negative clause prerequisites like "no other class entry talents"
    if (/^(no\s+other|cannot\s+have|must\s+not|without)\b/i.test(clean)) {
      continue;
    }

    // Check attribute prerequisites (e.g. "STR 2", "LUCK 2", "Dexterity 1")
    const attrPrereqMatch = clean.match(/^(str|strength|dex|dexterity|end|endurance|awr|awareness|int|intellect|cha|charisma|lck|luck|cor|coordination|san|sanity)\s*\+?(-?\d+)$/i);
    if (attrPrereqMatch && resolvedAttrs) {
      const attrKey = attrAliasMap[attrPrereqMatch[1].toLowerCase()];
      const reqVal = parseInt(attrPrereqMatch[2], 10);
      const curVal = getAttrScore(attrKey);
      if (curVal !== null && curVal >= reqVal) {
        continue;
      } else {
        if (!missingPrereqs.includes(p)) missingPrereqs.push(p);
        continue;
      }
    }

    // Check level prerequisites (e.g. "Level 2", "Character Level 2", "2nd Level", "Level 2 or higher")
    const levelPrereqMatch = clean.match(/(?:character\s*)?level\s*(\d+)|(\d+)(?:st|nd|rd|th)\s*level/i);
    if (levelPrereqMatch) {
      const requiredLevel = parseInt(levelPrereqMatch[1] || levelPrereqMatch[2], 10);
      if (actorLevel !== null && actorLevel >= requiredLevel) {
        continue; // Level requirement met
      } else if (actorLevel !== null) {
        if (!missingPrereqs.includes(p)) missingPrereqs.push(p);
        continue;
      }
    }

    if (!ownedNames.has(clean) && !ownedNames.has(norm) && !ownedNames.has(arabic)) {
      if (!missingPrereqs.includes(p)) missingPrereqs.push(p);
    }
  }

  const conflictingTalents = [];
  for (const inc of data.incompatibilities) {
    const clean = inc.toLowerCase().trim();
    const norm = normalizeTalentName(inc);
    if (ownedNames.has(clean) || ownedNames.has(norm)) {
      conflictingTalents.push(inc);
    }
  }

  let prereqTooltip = "";
  if (missingPrereqs.length > 0) {
    prereqTooltip = `Requires: ${missingPrereqs.join(", ")}`;
  } else if (conflictingTalents.length > 0) {
    prereqTooltip = `Incompatible with: ${conflictingTalents.join(", ")}`;
  }

  return {
    isAvailable: missingPrereqs.length === 0 && conflictingTalents.length === 0,
    missingPrereqs,
    conflictingTalents,
    prereqTooltip,
  };
}

/**
 * Resolves starting features, sublineages, choice groups, and eligible unique features for a chosen lineage.
 * Uses structured description parsing (headings, @UUID links), folder chains, and document matching.
 * @param {Item} selectedLineage
 * @param {Array<Item>} allLineageDocs
 * @returns {{
 *   baseStartingFeatures: Array<Item>,
 *   startingFeatures: Array<Item>,
 *   sublineages: Array<{ name: string, description: string, features: Array<Item> }>,
 *   choiceGroups: Array<{ name: string, key: string, choices: Array<{ id: string, name: string, item: Item }> }>,
 *   uniqueFeatures: Array<Item>,
 *   uniqueCount: number,
 * }}
 */
export function resolveLineageFeatures(selectedLineage, allLineageDocs = []) {
  if (!selectedLineage) {
    return {
      baseStartingFeatures: [],
      startingFeatures: [],
      sublineages: [],
      choiceGroups: [],
      uniqueFeatures: [],
      uniqueCount: 0,
    };
  }

  const rawDesc = String(selectedLineage.system?.description?.value ?? selectedLineage.system?.description ?? "");
  const baseName = selectedLineage.name.replace(/lineage/i, "").trim().toLowerCase();
  const lineageFullName = String(selectedLineage.name || "").trim().toLowerCase();

  // 1. Gather all candidate documents belonging to this lineage, strictly excluding the lineage item itself
  const selectedId = String(selectedLineage.id || selectedLineage._id || "").toLowerCase();
  const candidates = allLineageDocs.filter(d => {
    const dId = String(d.id || d._id || "").toLowerCase();
    if (dId && dId === selectedId) return false;
    const dName = String(d.name || "").trim().toLowerCase();
    const dBase = dName.replace(/lineage/i, "").trim();
    if (dName === baseName || dName === lineageFullName || dBase === baseName) {
      return false; // Exclude lineage document itself
    }
    if (d.type === "lineage" || d.type === "ancestry" || d.system?.category === "lineage" || d.system?.category === "ancestry") {
      return false;
    }
    return true;
  });

  const docMap = new Map();
  for (const doc of candidates) {
    const docId = (doc.id || doc._id || "").toLowerCase();
    const docName = String(doc.name || "").toLowerCase().trim();
    if (docId) docMap.set(docId, doc);
    if (docName) docMap.set(docName, doc);
  }

  const resolveDoc = (uuidOrId, name) => {
    if (uuidOrId) {
      const cleanId = String(uuidOrId).split(".").pop().toLowerCase();
      if (docMap.has(cleanId)) return docMap.get(cleanId);
      const byId = candidates.find(c => (c.id || c._id || "").toLowerCase() === cleanId);
      if (byId) return byId;
    }
    if (name) {
      const cleanName = String(name).toLowerCase().trim();
      if (docMap.has(cleanName)) return docMap.get(cleanName);
      const byName = candidates.find(c => String(c.name || "").toLowerCase().trim() === cleanName);
      if (byName) return byName;
    }
    return null;
  };

  // Strict folder-to-lineage matcher so "Elf" doesn't match "Half-Elf" and "Orc" doesn't match "Half-Orc"
  const escapedBase = baseName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const strictLineageFolderRe = new RegExp(
    `^(?:all\\s+)?${escapedBase}(?:\\s+(?:starting|all|unique|choice|milestone|core|base|lineage)?\\s*features?|\\s+lineage|\\s+traits?|\\s+talents?)?$`,
    "i"
  );
  const folderMatchesLineage = (folderName) => {
    const norm = String(folderName || "").toLowerCase().replace(/^\d+[\.\s:_-]+/, "").trim();
    if (!norm) return false;
    const stripped = norm.replace(/\s*lineage$/i, "").trim();
    if (stripped === baseName || norm === lineageFullName) return true;
    return strictLineageFolderRe.test(norm);
  };

  // 2. Base Starting Features (strictly under "Starting Features" heading in HTML description)
  const baseStartingFeatures = [];
  const startingMatch = rawDesc.match(/<h([23])[^>]*>(?:(?!<\/h\1>)[\s\S])*?starting features(?:(?!<\/h\1>)[\s\S])*?<\/h\1>([\s\S]*?)(?=<h[23]\b|$)/i);
  if (startingMatch) {
    const stHtml = startingMatch[2];
    // Stop before inline "Unique Feature" text (e.g. Bhrunai)
    const beforeUnique = stHtml.split(/unique\s+features?/i)[0];
    const matches = [...beforeUnique.matchAll(/@UUID\[([^\]]+)\](?:\{([^}]+)\})?/gi)];
    for (const m of matches) {
      const item = resolveDoc(m[1], m[2]);
      if (item && !baseStartingFeatures.some(f => (f.id || f._id) === (item.id || item._id) || f.name === item.name)) {
        baseStartingFeatures.push(item);
      }
    }
  }

  // 3. Sublineages (under "Sublineage" heading in HTML, divided by <h4>)
  const sublineages = [];
  const subMatch = rawDesc.match(/<h([23])[^>]*>(?:(?!<\/h\1>)[\s\S])*?sublineage(?:(?!<\/h\1>)[\s\S])*?<\/h\1>([\s\S]*?)(?=<h[23]\b|$)/i);
  if (subMatch) {
    const subHtml = subMatch[2];
    const parts = subHtml.split(/<h4[^>]*>/i);
    for (let i = 1; i < parts.length; i++) {
      const part = parts[i];
      const hEnd = part.indexOf("</h4>");
      if (hEnd === -1) continue;
      const subName = part.substring(0, hEnd).replace(/<[^>]+>/g, "").trim();
      const normSub = subName.toLowerCase().replace(/lineage/i, "").trim();
      if (!normSub || normSub === baseName || normSub === lineageFullName) continue; // Lineage name is NOT a sublineage!

      const content = part.substring(hEnd + 5);
      const subDescMatch = content.match(/<p>([\s\S]*?)<\/p>/i);
      const subDesc = subDescMatch ? subDescMatch[1].replace(/<[^>]+>/g, "").trim() : "";

      const feats = [];
      const matches = [...content.matchAll(/@UUID\[([^\]]+)\](?:\{([^}]+)\})?/gi)];
      for (const m of matches) {
        const item = resolveDoc(m[1], m[2]);
        if (item && !feats.some(f => (f.id || f._id) === (item.id || item._id) || f.name === item.name)) {
          feats.push(item);
        }
      }
      sublineages.push({
        name: subName,
        description: subDesc,
        features: feats,
      });
    }
  }

  // 4. Choice Groups (e.g. Golem "Primary Material" / "Life Source", or any <h3/h4> choice section)
  const sublineageNamesLower = new Set(sublineages.map(s => s.name.toLowerCase()));
  const choiceGroups = [];
  const groupMatches = [...rawDesc.matchAll(/<h([34])[^>]*>((?:(?!<\/h\1>)[\s\S])*?)<\/h\1>([\s\S]*?)(?=<h[234]\b|$)/gi)];
  for (const gm of groupMatches) {
    const gName = gm[2].replace(/<[^>]+>/g, "").trim();
    const gNameLower = gName.toLowerCase();
    if (!gName || sublineageNamesLower.has(gNameLower)) continue;
    if (/^(?:starting\s+features?|sublineages?|unique\s+features?|all\s+.*features?|milestones?|traits?|physical\s+characteristics?|lore|appearance)$/i.test(gNameLower)) {
      continue;
    }
    const gHtml = gm[3];
    const isKnownChoiceHeading = /(?:primary material|life source)/i.test(gNameLower);
    const hasChoicePrompt = /\b(?:choose|select|pick)\s+(?:one|1)\b/i.test(gHtml.replace(/<[^>]+>/g, " "));
    if (!isKnownChoiceHeading && !hasChoicePrompt) continue;

    const choices = [];
    const matches = [...gHtml.matchAll(/@UUID\[([^\]]+)\](?:\{([^}]+)\})?/gi)];
    for (const m of matches) {
      const item = resolveDoc(m[1], m[2]);
      if (item && !choices.some(c => c.id === (item.id || item._id))) {
        choices.push({
          id: item.id || item._id,
          name: m[2] || item.name,
          item,
        });
      }
    }
    if (choices.length >= (isKnownChoiceHeading ? 1 : 2)) {
      choiceGroups.push({
        name: gName,
        key: gNameLower.replace(/[^a-z0-9]/g, "_"),
        choices,
      });
    }
  }

  // 5. Folder Hierarchy & Explicit Tag Integration (Homebrew / Compendium Folder structure)
  // Hierarchy: Parent folder = Ancestry Name, Secondary folder = "(Lineage Name) Starting Features", "All (Lineage Name) Features", or Sublineage Name
  // IMPORTANT: Sublineage and Choice Group features also reside in the "(Lineage Name) Starting Features" compendium folder!
  // Never add sublineage or choice-group features into baseStartingFeatures!
  const sublineageAndChoiceIds = new Set([
    ...sublineages.flatMap(s => s.features.flatMap(f => [(f.id || f._id || "").toLowerCase(), String(f.name || "").toLowerCase().trim()])),
    ...choiceGroups.flatMap(g => g.choices.flatMap(c => [(c.id || "").toLowerCase(), String(c.name || "").toLowerCase().trim(), String(c.item?.name || "").toLowerCase().trim()])),
  ]);
  const parsedStartingFromHtml = baseStartingFeatures.length > 0;

  const uniqueFolderFeatures = [];
  for (const doc of candidates) {
    const docIdLower = (doc.id || doc._id || "").toLowerCase();
    const docNameLower = String(doc.name || "").toLowerCase().trim();
    const tags = parseExplicitItemTags(doc);
    const rawChain = doc._folderChain || getDocumentFolderChain(doc) || [];
    const filteredChain = rawChain.filter(f => !/^(?:\d+\.\s*)?(?:lineages?|ancestries?|compendium|items?)$/i.test(f.trim()));

    // Check if doc belongs to this ancestry via tags or folder chain
    const tagAncestry = (tags.ancestry || tags.lineage || doc._customParent || "").toLowerCase().replace(/lineage/i, "").trim();
    const folderAncestry = filteredChain.length > 0 ? filteredChain[0].toLowerCase().replace(/lineage/i, "").trim() : "";
    const belongsToLineage = (tagAncestry && (tagAncestry === baseName || tagAncestry === lineageFullName))
      || (folderAncestry && (folderAncestry === baseName || folderAncestry === lineageFullName))
      || filteredChain.some(f => folderMatchesLineage(f))
      || (doc._customCategory === "sublineage" && (!doc._customParent || doc._customParent.toLowerCase().replace(/lineage/i, "").trim() === baseName));

    if (!belongsToLineage) continue;

    // Skip if already assigned to a sublineage or choice group
    if (sublineageAndChoiceIds.has(docIdLower) || sublineageAndChoiceIds.has(docNameLower)) {
      continue;
    }

    const featureTag = tags.feature ? tags.feature.toLowerCase() : "";

    // A) Starting / Core Features: "(Lineage Name) Starting Features", "Starting Features", "Core Features"
    const isStartingFolder = filteredChain.some(f => /starting/i.test(f) || /^(base|core)\s+features?/i.test(f))
      || (doc.folder?.name && /starting/i.test(doc.folder.name));
    const isStartingTag = featureTag === "starting" || featureTag === "base" || featureTag === "core";
    if (isStartingTag || isStartingFolder) {
      if ((isStartingTag || !parsedStartingFromHtml) && !baseStartingFeatures.some(f => (f.id || f._id) === (doc.id || doc._id) || f.name === doc.name)) {
        baseStartingFeatures.push(doc);
      }
      continue;
    }

    // B) All Features / Milestone / Unique: "All (Lineage Name) Features", "All Features", "Unique Features", "Choice Features"
    const isAllFeaturesFolder = filteredChain.some(f => /^all\s+/i.test(f) || /all\s+.*features?/i.test(f) || /^(unique|choice|milestones?)(\s+features?|\s+options?)?$/i.test(f))
      || (doc.folder?.name && (/^all\s+/i.test(doc.folder.name) || /all\s+.*features?/i.test(doc.folder.name)));
    const isAllFeaturesTag = featureTag === "all" || featureTag === "unique" || featureTag === "choice" || featureTag === "milestone";
    if (isAllFeaturesTag || isAllFeaturesFolder) {
      if (!uniqueFolderFeatures.some(f => (f.id || f._id) === (doc.id || doc._id) || f.name === doc.name)) {
        uniqueFolderFeatures.push(doc);
      }
      continue;
    }

    // C) Sublineages (Sublineage folder, tag, or custom sublineage compendium e.g. "Wood Elf", "High Elf")
    // Note: The lineage name itself or generic feature folders are NEVER sublineages
    const subFolder = filteredChain.find(f => {
      const norm = f.toLowerCase().replace(/lineage/i, "").trim();
      return norm && norm !== baseName && norm !== lineageFullName && !/^(starting|base|core|all|unique|choice|features|talents|traits|milestones)/i.test(f) && !f.toLowerCase().endsWith("features");
    });
    const customSubName = doc._customCategory === "sublineage" ? (doc._customTrack || (filteredChain.length > 0 ? filteredChain[filteredChain.length - 1] : null) || doc._compendiumPack?.metadata?.label || doc._compendiumPack?.title || doc.name) : null;
    const subName = tags.sublineage || customSubName || subFolder;
    if (subName) {
      const normSub = subName.toLowerCase().replace(/lineage/i, "").trim();
      if (normSub && normSub !== baseName && normSub !== lineageFullName && !/^(starting|base|core|all|unique|choice|features|talents|traits|milestones)/i.test(subName) && !subName.toLowerCase().endsWith("features")) {
        let sub = sublineages.find(s => s.name.toLowerCase() === subName.toLowerCase());
        if (!sub) {
          sub = { name: subName, description: "", features: [] };
          sublineages.push(sub);
        }
        if (!sub.features.some(f => (f.id || f._id) === (doc.id || doc._id) || f.name === doc.name)) {
          sub.features.push(doc);
        }
      }
    }
  }

  // 6. Unique Features Pool (for Level 1 Unique Feature selection and Level 5/10/15/20/25/29 Milestones)
  const assignedIds = new Set([
    ...baseStartingFeatures.map(f => (f.id || f._id || "").toLowerCase()),
    ...baseStartingFeatures.map(f => String(f.name || "").toLowerCase().trim()),
    ...sublineages.flatMap(s => s.features.flatMap(f => [(f.id || f._id || "").toLowerCase(), String(f.name || "").toLowerCase().trim()])),
    ...choiceGroups.flatMap(g => g.choices.flatMap(c => [(c.id || "").toLowerCase(), String(c.name || "").toLowerCase().trim()])),
  ]);

  const uniqueFeatures = [...uniqueFolderFeatures];
  for (const doc of candidates) {
    const dId = (doc.id || doc._id || "").toLowerCase();
    const dName = String(doc.name || "").toLowerCase().trim();
    const dBase = dName.replace(/lineage/i, "").trim();
    if (dName === baseName || dName === lineageFullName || dBase === baseName) continue; // Exclude lineage itself
    if (assignedIds.has(dId) || assignedIds.has(dName)) continue;

    // Check if doc belongs to this lineage's folder chain
    const chain = (doc._folderChain || getDocumentFolderChain(doc)).map(f => f.toLowerCase().trim());
    const tags = parseExplicitItemTags(doc);
    const tagAncestry = (tags.ancestry || tags.lineage || "").toLowerCase().replace(/lineage/i, "").trim();
    const belongs = chain.some(f => folderMatchesLineage(f)) || (tagAncestry && (tagAncestry === baseName || tagAncestry === lineageFullName));
    if (!belongs) continue;

    if (uniqueFeatures.some(u => (u.id || u._id) === (doc.id || doc._id) || String(u.name || "").toLowerCase().trim() === dName)) continue;
    uniqueFeatures.push(doc);
  }

  // Sort unique features alphabetically
  uniqueFeatures.sort((a, b) => (a.name || "").localeCompare(b.name || ""));

  // 7. Unique Feature Count at Level 1
  // Lineages with sublineages (Elf, Dwarf, Elemental, Fiendblood, Raedeen) or choice groups (Golem)
  // do NOT gain an additional Unique Feature at level 1 — they gain their sublineage/choice features instead.
  let uniqueCount = 0;
  if (sublineages.length === 0 && choiceGroups.length === 0) {
    const beforeAllDesc = rawDesc.split(/<h([23])[^>]*>(?:(?!<\/h\1>)[\s\S])*?all\s+/i)[0];
    if (/choose\s+(?:two|2)\s+(?:additional\s+)?(?:options?|features?)/i.test(beforeAllDesc)) {
      uniqueCount = 2;
    } else if (/unique\s+features?/i.test(beforeAllDesc) || /choose\s+(?:one|1)\s+(?:additional\s+)?(?:feature|option)/i.test(beforeAllDesc)) {
      uniqueCount = 1;
    }
  }

  return {
    baseStartingFeatures,
    startingFeatures: baseStartingFeatures,
    sublineages,
    choiceGroups,
    uniqueFeatures,
    uniqueCount,
  };
}

/**
 * Groups a list of talent items by their Compendium Folder / Stack.
 * @param {Array<Item>} talentsList
 * @returns {Array<{ stackName: string, stackKey: string, talents: Array<Item> }>}
 */
export function groupTalentsByStack(talentsList = []) {
  const stackMap = new Map();

  for (const talent of talentsList) {
    const libEntry = getTalentLibraryEntry(talent);
    const chain = talent._folderChain || getDocumentFolderChain(talent);
    let stackName = "General Talents";
    if (libEntry?.stack) {
      stackName = libEntry.stack;
    } else if (libEntry?.class) {
      stackName = libEntry.class;
    } else if (chain.length > 0) {
      stackName = chain[chain.length - 1];
    } else if (talent.system?.category) {
      stackName = String(talent.system.category);
    } else if (talent.system?.tags) {
      const tags = Array.isArray(talent.system.tags) ? talent.system.tags : [talent.system.tags];
      if (tags.length > 0) stackName = String(tags[0]?.name || tags[0]?.label || tags[0]);
    }

    if (!stackName.toLowerCase().endsWith("stack") && !stackName.toLowerCase().endsWith("talents")) {
      stackName = `${stackName} Stack`;
    }

    const key = stackName.toLowerCase();
    if (!stackMap.has(key)) {
      stackMap.set(key, { stackName, stackKey: key, talents: [] });
    }
    const stackTalents = stackMap.get(key).talents;
    const tName = normalizeTalentName(talent.name);
    if (!stackTalents.some(existing => normalizeTalentName(existing.name) === tName)) {
      stackTalents.push(talent);
    }
  }

  return Array.from(stackMap.values()).sort((a, b) => a.stackName.localeCompare(b.stackName));
}

/* ─────────────────────────────────────────────────────────────────────────
 *  Talent Tree Graph Builder (MythCraft SRD Tier Layout)
 * ──────────────────────────────────────────────────────────────────────── */

/**
 * Builds connected talent trees with structured tiers, branch ranks, and edges.
 * @param {Array<Item>} talentsList - All available talents in compendium/folder
 * @param {Array<Item|string>} [actorTalents=[]] - Owned talents on actor
 * @returns {Array<{ trackTitle: string, root: object, nodes: Array<object>, tiers: Array<{ tierNumber: number, label: string, nodes: Array<object> }>, isStarted: boolean }>}
 */
/**
 * Builds connected talent trees with structured tiers, branch ranks, and edges.
 * Groups talents by Compendium Folder / Stack, then structures nodes into SRD Tiers.
 * @param {Array<Item>} talentsList - All available talents in compendiums
 * @param {Array<Item|string>} [actorTalents=[]] - Owned talents on actor
 * @returns {Array<{ trackTitle: string, category: string, root: object, nodes: Array<object>, tiers: Array<{ tierNumber: number, label: string, nodes: Array<object> }>, isStarted: boolean }>}
 */
export const MYTHCRAFT_CANONICAL_CLASSES = [
  "Berzerker",
  "Cleric",
  "Mage",
  "Oracle",
  "Pugilist",
  "Ranger",
  "Rogue",
  "Tinkerer",
  "Troubadour",
  "Vessel",
  "Warrior",
  "Witch",
  "Zealot",
];

export const MYTHCRAFT_CANONICAL_SPECS = [
  "Combat Stack",
  "Command Stack",
  "Defense Stack",
  "Skill Stack",
];

export const MYTHCRAFT_CANONICAL_MAGIC = [
  "Arcane",
  "Divine",
  "Occult",
  "Primal",
  "Psionic",
];

export function buildTalentTrees(talentsList = [], actorTalents = [], { effectiveLevel = null, attributes = null } = {}) {
  const ownedNames = new Set();
  for (const t of actorTalents) {
    const raw = typeof t === "string" ? t : t.name;
    if (!raw) continue;
    ownedNames.add(raw.toLowerCase().trim());
    const norm = normalizeTalentName(raw);
    ownedNames.add(norm);
    const arabic = norm.replace(/\b(i|ii|iii|iv|v|vi|vii|viii|ix|x)\b/g, (m) => {
      const rMap = { i: "1", ii: "2", iii: "3", iv: "4", v: "5", vi: "6", vii: "7", viii: "8", ix: "9", x: "10" };
      return rMap[m] || m;
    });
    ownedNames.add(arabic);
  }

  const rootTreeMap = new Map();

  for (const t of talentsList) {
    if (isDisallowedTalentItem(t)) {
      continue;
    }

    const type = String(t.type || "").toLowerCase();
    if (type && type !== "talent" && type !== "feature") {
      continue;
    }

    const docName = String(t.name || "").toLowerCase().trim();
    const docNameClean = normalizeTalentName(docName);
    const trackInfo = resolveTalentTrackInfo(t);
    let category = trackInfo.category;
    let rootName = trackInfo.rootName;
    let trackName = trackInfo.trackName;
    let isEntry = trackInfo.isEntry;

    rootName = rootName
      .replace(/^\d+[\.\s:_-]*/, "")
      .replace(/^chapter\s*\d+[\s:_-]*/i, "")
      .replace(/\s+stack$/i, "")
      .replace(/\s+track$/i, "")
      .replace(/\s+talents$/i, "")
      .trim() || "General";

    trackName = trackName
      .replace(/^\d+[\.\s:_-]*/, "")
      .replace(/^chapter\s*\d+[\s:_-]*/i, "")
      .replace(/\s+stack$/i, "")
      .replace(/\s+track$/i, "")
      .replace(/\s+talents$/i, "")
      .trim() || "General";

    const rootKey = `${category}:${rootName}`.toLowerCase();
    if (!rootTreeMap.has(rootKey)) {
      rootTreeMap.set(rootKey, {
        id: rootKey,
        title: rootName,
        category,
        entryTalents: [],
        trackGroups: new Map(),
      });
    }

    const rootObj = rootTreeMap.get(rootKey);
    const isMagicEntryDoc = category === "magic" && (parseTalentData(t).isMagicEntry || Boolean(MAGIC_ENTRY_BY_NAME[docName]) || Boolean(MAGIC_ENTRY_BY_NAME[docNameClean]));
    if (isEntry || isMagicEntryDoc || /entry\b/i.test(t.name) || (/class\b/i.test(t.name) && category === "class" && trackName.includes("Entry"))) {
      const entryKey = trackInfo.canonicalId || normalizeTalentName(t.name).replace(/\s*entry$/i, "");
      const exists = rootObj.entryTalents.some(et => {
        const etKey = resolveTalentTrackInfo(et).canonicalId || normalizeTalentName(et.name).replace(/\s*entry$/i, "");
        return etKey === entryKey;
      });
      if (!exists) {
        rootObj.entryTalents.push(t);
      }
    } else {
      const trackKey = trackName.toLowerCase();
      if (!rootObj.trackGroups.has(trackKey)) {
        rootObj.trackGroups.set(trackKey, {
          trackName,
          talents: [],
        });
      }
      rootObj.trackGroups.get(trackKey).talents.push(t);
    }
  }

  function createNode(t) {
    const parsed = parseTalentData(t);
    const id = t.id || t._id || t.name;
    const name = t.name.trim();
    const norm = normalizeTalentName(name);
    const arabic = norm.replace(/\b(i|ii|iii|iv|v|vi|vii|viii|ix|x)\b/g, (m) => {
      const rMap = { i: "1", ii: "2", iii: "3", iv: "4", v: "5", vi: "6", vii: "7", viii: "8", ix: "9", x: "10" };
      return rMap[m] || m;
    });
    const isOwned = ownedNames.has(name.toLowerCase().trim()) || ownedNames.has(norm) || ownedNames.has(arabic);
    const availability = checkTalentAvailability(t, actorTalents, { effectiveLevel, attributes });

    const actorItem = (actorTalents || []).find(at => {
      const atNorm = normalizeTalentName(at.name);
      return atNorm === norm || at.name.toLowerCase().trim() === name.toLowerCase();
    });
    const flags = actorItem?.flags?.["mythcraft-essence-sheet"] || t.flags?.["mythcraft-essence-sheet"] || {};
    let parentTalentId = flags.parentTalentId || null;
    let parentTalentName = flags.parentTalentName || null;
    let isGrantedTalent = Boolean(flags.isGrantedTalent || parentTalentName || parentTalentId);
    const grantedTalentNames = Array.from(flags.grantedTalentNames || []);

    if (!parentTalentName && actorTalents) {
      const grantingParent = actorTalents.find(at => {
        const gn = at.flags?.["mythcraft-essence-sheet"]?.grantedTalentNames;
        return Array.isArray(gn) && gn.some(n => normalizeTalentName(n) === norm);
      });
      if (grantingParent) {
        isGrantedTalent = true;
        parentTalentName = grantingParent.name;
        parentTalentId = grantingParent.id;
      }
    }

    if (actorItem && grantedTalentNames.length === 0) {
      for (const at of actorTalents) {
        if (at.flags?.["mythcraft-essence-sheet"]?.parentTalentId === actorItem.id ||
            normalizeTalentName(at.flags?.["mythcraft-essence-sheet"]?.parentTalentName) === norm) {
          if (!grantedTalentNames.includes(at.name)) grantedTalentNames.push(at.name);
        }
      }
    }

    return {
      id,
      canonicalId: parsed.canonicalId || null,
      item: t,
      name,
      img: resolveItemIcon(t, t.img, "talent"),
      description: t.system?.description?.value ?? t.system?.description ?? "",
      prerequisites: parsed.prerequisites,
      incompatibilities: parsed.incompatibilities,
      repeatable: Boolean(parsed.repeatable),
      grantedTalents: parsed.grantedTalents || [],
      automatable: Boolean(parsed.automatable),
      tags: parsed.tags || [],
      isOwned,
      isAvailable: availability.isAvailable,
      missingPrereqs: availability.missingPrereqs,
      prereqTooltip: availability.prereqTooltip,
      isGrantedTalent,
      parentTalentId,
      parentTalentName,
      grantedTalentNames,
      children: [],
      parents: [],
      tier: 1,
    };
  }

  const rootTrees = [];
  for (const root of rootTreeMap.values()) {
    const entryNodes = root.entryTalents.map(createNode);
    const tracks = [];

    for (const group of root.trackGroups.values()) {
      const nodeMap = new Map();
      for (const t of group.talents) {
        const node = createNode(t);
        nodeMap.set(node.name.toLowerCase(), node);
      }

      for (const node of nodeMap.values()) {
        for (const prereq of node.prerequisites) {
          const pNode = nodeMap.get(String(prereq ?? "").toLowerCase().trim());
          if (pNode && pNode !== node) {
            pNode.children.push(node);
            node.parents.push(pNode);
          }
        }
      }

      function computeTier(node, visited = new Set()) {
        if (visited.has(node.id)) return node.tier;
        visited.add(node.id);
        if (node.parents.length === 0) {
          node.tier = 1;
        } else {
          let maxParentTier = 0;
          for (const p of node.parents) {
            maxParentTier = Math.max(maxParentTier, computeTier(p, visited));
          }
          node.tier = maxParentTier + 1;
        }
        if (/\bIII\b/i.test(node.name)) node.tier = Math.max(node.tier, 3);
        else if (/\bII\b/i.test(node.name)) node.tier = Math.max(node.tier, 2);
        return node.tier;
      }

      for (const node of nodeMap.values()) {
        computeTier(node);
        node.parentNames = node.parents.map(p => p.name);
        node.hasParents = node.parents.length > 0;
        node.hasChildren = node.children.length > 0;
      }

      const allNodes = Array.from(nodeMap.values());
      const isStarted = allNodes.some(n => n.isOwned);

      const tierMap = new Map();
      for (const n of allNodes) {
        const tNum = n.tier || 1;
        if (!tierMap.has(tNum)) tierMap.set(tNum, []);
        tierMap.get(tNum).push(n);
      }

      const tiers = Array.from(tierMap.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([tierNumber, nodes]) => ({
          tierNumber,
          label: `Tier ${tierNumber}`,
          nodes: nodes.sort((a, b) => a.name.localeCompare(b.name)),
        }));

      const subclassName = group.trackName.replace(/ track$/i, "").replace(/ stack$/i, "").trim();
      const trackTitle = `${subclassName.toUpperCase()} TRACK`;
      tracks.push({
        trackTitle,
        subclassName,
        category: root.category,
        rootTitle: root.title,
        entryNode: tiers[0]?.nodes?.[0] || null,
        nodes: allNodes,
        tiers,
        isStarted,
      });
    }

    const allRootNodes = [...entryNodes, ...tracks.flatMap(tr => tr.nodes)];
    const isRootStarted = allRootNodes.some(n => n.isOwned);
    const categorySuffix = root.category === "class" ? "CLASS" : root.category === "magic" ? "MAGIC" : "SPECIALIZATION";
    const upperRootTitle = root.title.toUpperCase();
    const displayTitle = upperRootTitle.endsWith(categorySuffix) ? upperRootTitle : `${upperRootTitle} ${categorySuffix}`;

    rootTrees.push({
      id: root.id,
      title: root.title,
      displayTitle,
      category: root.category,
      entryTalents: entryNodes,
      tracks: tracks.sort((a, b) => a.trackTitle.localeCompare(b.trackTitle)),
      nodes: allRootNodes,
      isStarted: isRootStarted,
    });
  }

  // ── AUTO-DISCOVER / HEAL PARENT-CHILD TALENT GRANTS ──
  // Ensure that all owned talents granted by another owned talent (directly or via track picks)
  // have their bidirectional parent-child linking flags established.
  const allNodesList = rootTrees.flatMap(t => t.nodes || []);
  const ownedNodes = allNodesList.filter(n => n.isOwned);

  for (const parentNode of ownedNodes) {
    const grants = Array.isArray(parentNode.grantedTalents) ? parentNode.grantedTalents : [];
    if (grants.length === 0) continue;

    for (const grant of grants) {
      if (grant.type === "grant_talent") {
        const gNorm = normalizeTalentName(grant.talentName);
        const altNorms = (grant.alternatives || []).map(normalizeTalentName);
        const childNode = ownedNodes.find(n => {
          if (n === parentNode) return false;
          const nNorm = normalizeTalentName(n.name);
          return nNorm === gNorm || altNorms.includes(nNorm);
        });
        if (childNode) {
          childNode.isGrantedTalent = true;
          childNode.parentTalentName = parentNode.name;
          childNode.parentTalentId = parentNode.id;
          if (!parentNode.grantedTalentNames.includes(childNode.name)) {
            parentNode.grantedTalentNames.push(childNode.name);
          }
        }
      } else if (grant.type === "pick_from_track") {
        const count = Number(grant.count) || 1;
        const cleanTrack = String(grant.track || "").toLowerCase().replace(/\s+(track|stack|talents?)$/i, "").trim();
        const matchingTrackNodes = ownedNodes.filter(n => {
          if (n === parentNode || n.isGrantedTalent) return false;
          const trk = resolveTalentTrackInfo(n.item || n);
          const rName = String(trk.rootName || "").toLowerCase();
          const tName = String(trk.trackName || "").toLowerCase();
          return cleanTrack.includes(rName) || cleanTrack.includes(tName) || rName.includes(cleanTrack) || tName.includes(cleanTrack);
        }).sort((a, b) => (a.tier || 1) - (b.tier || 1));

        for (let i = 0; i < Math.min(count, matchingTrackNodes.length); i++) {
          const childNode = matchingTrackNodes[i];
          childNode.isGrantedTalent = true;
          childNode.parentTalentName = parentNode.name;
          childNode.parentTalentId = parentNode.id;
          if (!parentNode.grantedTalentNames.includes(childNode.name)) {
            parentNode.grantedTalentNames.push(childNode.name);
          }
        }
      }
    }
  }

  return rootTrees.sort((a, b) => a.title.localeCompare(b.title));
}
