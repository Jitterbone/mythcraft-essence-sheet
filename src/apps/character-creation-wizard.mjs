/**
 * mythcraft-essence-sheet | src/apps/character-creation-wizard.mjs
 *
 * Interactive 6-Step Character Creation Wizard for the MythCraft System.
 */

import {
  getAvailableCompendiums,
  loadPacksDocuments,
  parseAttributeBonusPoints,
  parseFeatureSkillPointBonus,
  parseFeatureSkillData,
  MYTHCRAFT_SKILL_CATEGORIES,
  parseLineageAttributeBonusSources,
  parseLineageMilestones,
  getAttributeLevelCap,
  calculateAttributePool,
  BACKGROUND_CANON_DATA,
  BACKGROUND_ENCOURAGED_PROFESSIONS,
  PROFESSION_CANON_DATA,
  buildCanonicalProfessionDoc,
  getBackgroundSkillCap,
  parseBackgroundData,
  parseProfessionData,
  parseTalentData,
  checkTalentAvailability,
  resolveLineageFeatures,
  groupTalentsByStack,
  buildTalentTrees,
  getDocumentFolderChain,
  parseExplicitItemTags,
} from "../features/compendium-parser.mjs";
import { getSpellLibraryEntry } from "../data/spell-library.mjs";
import { syncActorTalentActiveEffects } from "../features/active-effect-engine.mjs";
import {
  resolveEquipmentIcon,
  resolveTalentIcon,
  resolveItemIcon,
  applyDefaultEquipmentIcon,
  applyDefaultItemIcon,
  isDefaultIcon,
} from "../features/equipment-icons.mjs";
import { getSetting, setSetting } from "../settings.mjs";
import { getEnduranceThreshold, ENDURANCE_THRESHOLDS, calculateApMax } from "../features/hp-automation.mjs";
import { getMagicAttributeOptions } from "../features/homebrew-attributes.mjs";
import {
  CcxSound,
  setupCcxParticles,
  attachCcxInteractiveEffects,
  buildAttributeRadarSvg,
  buildAstralConstellationSvg,
  triggerStageCalloutBanner,
  playAwakeningFinaleSequence,
} from "../features/ccx-experience-engine.mjs";
import TalentGrantDialog, { isTalentGrantFullySatisfied } from "./talent-grant-dialog.mjs";
import TalentSkillAllocationDialog from "./talent-skill-dialog.mjs";
import { getTalentSkillPointGrant } from "../data/talent-skill-grants.mjs";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;

export default class CharacterCreationWizard extends HandlebarsApplicationMixin(ApplicationV2) {

  constructor(actor, options = {}) {
    super(options);
    this.actor = actor;
    this.currentStep = 1;
    this.maxUnlockedStep = 1;
    this._lastStep = 1;

    // State data
    this.data = {
      // Step 1: Lineage
      lineages: [],
      selectedLineageId: null,
      selectedSublineageName: null,
      selectedLineageChoices: {}, // { [groupKey]: choiceId }
      selectedUniqueFeatureIds: [],
      selectedFeatureId: null,
      expandedCardIds: new Set(),
      searches: { lineage: "", background: "", profession: "", talent: "", spell: "" },
      bonusAttributePoints: 0,
      bonusAttributeSources: [],
      lineageMilestones: "",

      // Step 2: Attributes
      attributes: {
        str: 0,
        dex: 0,
        end: 0,
        awr: 0,
        int: 0,
        cha: 0,
        lck: 0,
        cor: 0,
      },

      // Step 3: Stats
      hpMode: "set", // "set" | "roll"

      // Step 4: Background & Profession (BOPs)
      backgrounds: [],
      selectedBackgroundId: null,
      backgroundConfirmed: false,
      allocatedSkills: {}, // { [skillKey]: points }
      allocatedLineageSkills: {}, // { [skillKey]: points }
      wealthMode: "average", // "average" | "roll"

      professions: [],
      selectedProfessionId: null,
      professionConfirmed: false,
      selectedProfessionSkills: [],
      selectedProfessionPathId: null,
      selectedProfessionPathSkills: [],

      // Knave background: second profession
      selectedProfessionId2: null,
      professionConfirmed2: false,
      selectedProfessionSkills2: [],
      selectedProfessionPathId2: null,
      selectedProfessionPathSkills2: [],

      // Step 5: Talents
      talents: [],
      selectedTalentId: null,
      selectedExtraTalentIds: [],
      availableSpells: [],
      selectedSpellIds: [],
      magicAttribute: "int",
    };
  }

  /** @inheritdoc */
  static DEFAULT_OPTIONS = {
    id: "character-creation-wizard",
    classes: ["mythcraft", "essence-dialog", "character-creation-wizard", "ccx-fullscreen-window"],
    tag: "div",
    window: {
      title: "MythCraft — Character Creation Experience",
      icon: "fas fa-hat-wizard",
      resizable: true,
    },
    position: {
      width: 1520,
      height: 920,
    },
    actions: {
      nextStep: this._onNextStep,
      prevStep: this._onPrevStep,
      jumpToStep: this._onJumpToStep,
      selectLineage: this._onSelectLineage,
      selectSublineage: this._onSelectSublineage,
      selectLineageChoice: this._onSelectLineageChoice,
      selectLineageFeature: this._onSelectLineageFeature,
      adjustAttribute: this._onAdjustAttribute,
      setHpMode: this._onSetHpMode,
      selectBackground: this._onSelectBackground,
      confirmBackground: this._onConfirmBackground,
      adjustSkill: this._onAdjustSkill,
      adjustLineageSkill: this._onAdjustLineageSkill,
      setWealthMode: this._onSetWealthMode,
      selectProfession: this._onSelectProfession,
      confirmProfession: this._onConfirmProfession,
      toggleProfessionSkill: this._onToggleProfessionSkill,
      selectProfessionPath: this._onSelectProfessionPath,
      toggleProfessionPathSkill: this._onToggleProfessionPathSkill,
      selectProfession2: this._onSelectProfession2,
      confirmProfession2: this._onConfirmProfession2,
      toggleProfessionSkill2: this._onToggleProfessionSkill2,
      selectProfessionPath2: this._onSelectProfessionPath2,
      toggleProfessionPathSkill2: this._onToggleProfessionPathSkill2,
      selectTalent: this._onSelectTalent,
      toggleExtraTalent: this._onToggleExtraTalent,
      toggleSpell: this._onToggleSpell,
      setMagicAttribute: this._onSetMagicAttribute,
      toggleCardExpand: this._toggleCardExpand,
      setSearch: this._setSearch,
      viewTalent: this._onViewTalent,
      toggleCcxSound: this._onToggleCcxSound,
      finalize: this._onFinalize,
    },
  };

  /** @inheritdoc */
  static PARTS = {
    wizard: {
      template: "modules/mythcraft-essence-sheet/templates/essence/apps/character-creation-wizard.hbs",
    },
  };

  async loadCompendiumData() {
    const packs = getAvailableCompendiums();

    // Load Lineage, BOPs, Specialization Talents, Magic, and Spells packs in parallel;
    // load packs.magic once and partition into talents & spells; merge with dedicated spell packs;
    // lazy-load equipment in applyToActor().
    const [allLineageDocs, bopsDocs, specTalents, magicDocs, spellPackDocs] = await Promise.all([
      loadPacksDocuments(packs.lineages),
      loadPacksDocuments(packs.bops),
      loadPacksDocuments(packs.specTalents),
      loadPacksDocuments(packs.magic),
      loadPacksDocuments(packs.spells || []),
    ]);

    this.data.allLineageDocs = allLineageDocs;

    // Lineage folders contain features as well as the actual lineage item.
    // A document is a Lineage if it is NOT inside a child features subfolder (e.g. "Starting Features" or "All Features")
    // and its name matches the parent folder / ends with "lineage" / has type/category "lineage".
    const filteredLineages = allLineageDocs.filter(d => {
      const rawChain = d._folderChain || getDocumentFolderChain(d) || [];
      const filteredChain = rawChain.filter(f => !/^(?:\d+\.\s*)?(?:lineages?|ancestries?|compendium|items?)$/i.test(f.trim()));

      // If inside a child folder (e.g. "Starting Features", "All Features", "Features"), it is a feature, NOT a lineage
      if (filteredChain.length >= 2) {
        const subFolder = filteredChain[1].toLowerCase();
        if (/^(starting|base|core|all|unique|choice|features|talents|traits|milestones)/i.test(subFolder) || subFolder.includes("features")) {
          return false;
        }
      }

      const name = String(d.name || "").trim().toLowerCase();
      const tags = parseExplicitItemTags(d);
      if (tags.feature) return false; // Explicit feature tag

      if (d.type === "lineage" || d.type === "ancestry" || d.system?.category === "lineage" || d.system?.category === "ancestry") {
        return true;
      }

      if (name.endsWith(" lineage") || name.endsWith(" ancestry")) return true;

      // If at root of a lineage folder (e.g. folder "Bhrunai", item "Bhrunai")
      if (filteredChain.length === 1) {
        const folderBase = filteredChain[0].toLowerCase().replace(/lineage/i, "").trim();
        const itemBase = name.replace(/lineage/i, "").trim();
        if (folderBase && itemBase === folderBase) return true;
      }

      const folderName = String(d.folder?.name || d._source?.folder?.name || "").trim().toLowerCase();
      if (folderName) {
        const folderBase = folderName.replace(/lineage/i, "").trim();
        const itemBase = name.replace(/lineage/i, "").trim();
        if (folderBase && itemBase === folderBase) return true;
      }

      return false;
    });
    this.data.lineages = filteredLineages;
    this.data.lineages.sort((a, b) => a.name.localeCompare(b.name));

    this.data.allBopsDocs = bopsDocs;

    const isDocOfCategory = (d, categoryName) => {
      const target = categoryName.toLowerCase();
      const cat = String(d.system?.category || "").toLowerCase();
      const type = String(d.type || "").toLowerCase();
      const name = String(d.name || "").toLowerCase();
      if (cat === target || type === target || name.includes(target)) return true;

      const rawTags = d.system?.tags;
      if (!rawTags) return false;
      if (Array.isArray(rawTags)) {
        return rawTags.some(t => String(t?.name || t?.label || t?.id || t).toLowerCase().includes(target));
      }
      if (rawTags instanceof Set) {
        return Array.from(rawTags).some(t => String(t?.name || t?.label || t?.id || t).toLowerCase().includes(target));
      }
      if (typeof rawTags === "object") {
        return Object.values(rawTags).some(t => String(t?.name || t?.label || t?.id || t).toLowerCase().includes(target));
      }
      return String(rawTags).toLowerCase().includes(target);
    };

    this.data.backgrounds = bopsDocs.filter(d => {
      const name = String(d.name || "").trim().toLowerCase();
      if (name.includes(": rank") || name.includes(" list") || name.includes("modifications")) return false;
      const bgKey = name.replace(/ background$/i, "").trim();
      return d.type === "background" || d.system?.category === "background" || Boolean(BACKGROUND_CANON_DATA[bgKey]);
    }).sort((a, b) => a.name.localeCompare(b.name));

    this.data.professions = bopsDocs.filter(d => {
      const name = String(d.name || "").trim().toLowerCase();
      if (name.includes(": rank") || name.includes(" list") || name.includes("modifications")) return false;
      const profKey = name.replace(/\s*profession$/i, "").trim();
      return d.type === "profession" || d.system?.category === "profession" || name.endsWith(" profession") || isDocOfCategory(d, "profession") || Boolean(PROFESSION_CANON_DATA[profKey]);
    });

    const existingProfKeys = new Set(
      this.data.professions.map(p => String(p.name || "").trim().toLowerCase().replace(/\s*profession$/i, "").trim())
    );
    const fallbackType = this.data.professions[0]?.type || "profession";
    for (const key of Object.keys(PROFESSION_CANON_DATA)) {
      if (!existingProfKeys.has(key)) {
        const virtualDoc = buildCanonicalProfessionDoc(key, fallbackType);
        if (virtualDoc) this.data.professions.push(virtualDoc);
      }
    }
    this.data.professions.sort((a, b) => a.name.localeCompare(b.name));

    // Partition magicDocs into talents and spells, and merge dedicated spell packs
    const magicTalents = [];
    const rawSpells = [];
    for (const doc of magicDocs) {
      if (doc.type === "talent") magicTalents.push(doc);
      else if (doc.type === "spell" || doc.type === "cantrip") rawSpells.push(doc);
    }
    for (const doc of spellPackDocs) {
      if (doc.type === "spell" || doc.type === "cantrip") rawSpells.push(doc);
    }

    // Starting Talents: Specialization and Magic Entry talents (Level 1 characters cannot take Class talents)
    const rawTalents = [...specTalents, ...magicTalents];
    const seenTalents = new Set();
    this.data.talents = [];
    for (const t of rawTalents) {
      const norm = (t.name || "").toLowerCase().trim();
      if (!seenTalents.has(norm)) {
        seenTalents.add(norm);
        this.data.talents.push(t);
      }
    }

    // Magic Spells & Cantrips (deduplicated by uuid/id and normalized name)
    const seenSpellIds = new Set();
    const seenSpellNames = new Set();
    this.data.availableSpells = [];
    for (const s of rawSpells) {
      const idKey = s.uuid || s.id || s._id || "";
      const norm = (s.name || "").toLowerCase().trim();
      if ((idKey && seenSpellIds.has(idKey)) || (norm && seenSpellNames.has(norm))) continue;
      if (idKey) seenSpellIds.add(idKey);
      if (norm) seenSpellNames.add(norm);
      this.data.availableSpells.push(s);
    }
  }

  /** @inheritdoc */
  async _prepareContext(options) {
    if (!this._compendiumsLoaded) {
      await this.loadCompendiumData();
      this._compendiumsLoaded = true;
    }

    // 1. Detect and register Custom Attributes & Sanity
    const coreKeys = new Set(["str", "dex", "end", "awr", "int", "cha", "lck", "cor"]);
    const sanityEnabled = Boolean(getSetting("enableSanity", false));
    const validCustomKeys = new Set();
    if (sanityEnabled) {
      validCustomKeys.add("san");
      if (this.data.attributes.san === undefined) {
        this.data.attributes.san = 0;
      }
    }

    const customAttrsSetting = getSetting("customAttributes", []);
    if (Array.isArray(customAttrsSetting)) {
      for (const ca of customAttrsSetting) {
        const key = (typeof ca === "string" ? ca : ca?.key || ca?.id || "").toLowerCase().trim();
        if (key && !coreKeys.has(key)) {
          validCustomKeys.add(key);
          if (this.data.attributes[key] === undefined) {
            this.data.attributes[key] = 0;
          }
        }
      }
    }

    // Clean up this.data.attributes so no unintended system keys pollute the attributes list
    for (const k of Object.keys(this.data.attributes)) {
      const lower = k.toLowerCase().trim();
      if (!coreKeys.has(lower) && !validCustomKeys.has(lower)) {
        delete this.data.attributes[k];
      }
    }

    // Base pool is 5 points for core 6 attributes. Each enabled custom attribute grants an additional +1 attribute point!
    const customAttrCount = validCustomKeys.size;
    const baseAttributePool = 5 + customAttrCount;

    const levelCap = getAttributeLevelCap(1); // At level 1, max +2
    const pool = calculateAttributePool(this.data.attributes, this.data.bonusAttributePoints, baseAttributePool);

    const attrNames = {
      str: "Strength",
      dex: "Dexterity",
      end: "Endurance",
      awr: "Awareness",
      int: "Intellect",
      cha: "Charisma",
      lck: "Luck",
      cor: "Coordination",
      san: "Sanity",
    };
    const attributesList = Object.entries(this.data.attributes).map(([key, val]) => ({
      key,
      label: key.toUpperCase(),
      name: attrNames[key] || key.toUpperCase(),
      value: val,
      isAtCap: val >= levelCap,
      canIncrease: val < levelCap && pool.remaining > 0,
      canDecrease: val > -3,
    }));

    // Selected Lineage Data
    const selectedLineage = this.data.lineages.find(l => l.id === this.data.selectedLineageId);

    // Resolve starting features, sublineages, choice groups, and unique features (cached per selectedLineageId)
    if (this._cachedLineageId !== (this.data.selectedLineageId || null)) {
      this._cachedLineageId = this.data.selectedLineageId || null;
      this._cachedLineageParsed = selectedLineage
        ? resolveLineageFeatures(selectedLineage, this.data.allLineageDocs || [])
        : {
            baseStartingFeatures: [],
            startingFeatures: [],
            sublineages: [],
            choiceGroups: [],
            uniqueFeatures: [],
            uniqueCount: 0,
          };
    }
    const lineageParsed = this._cachedLineageParsed;

    // Sublineage resolution
    const selectedSublineage = lineageParsed.sublineages.find(s => s.name === this.data.selectedSublineageName) || null;
    const sublineageFeatures = selectedSublineage ? selectedSublineage.features : [];

    // Choice groups resolution (e.g. Golem Primary Material & Life Source)
    const selectedChoiceFeatures = [];
    const choiceGroupsWithState = (lineageParsed.choiceGroups || []).map(group => {
      const selectedId = this.data.selectedLineageChoices?.[group.key] || "";
      const rawChosen = group.choices.find(c => c.id === selectedId);
      if (rawChosen?.item) {
        selectedChoiceFeatures.push(rawChosen.item);
      }
      const choicesWithState = group.choices.map(c => ({
        ...c,
        img: resolveItemIcon(c.item || c, c.item?.img, "feature"),
        isSelected: c.id === selectedId,
      }));
      const chosenOption = choicesWithState.find(c => c.id === selectedId) || null;
      return {
        ...group,
        selectedId,
        chosenOption,
        choices: choicesWithState,
      };
    });

    // Active granted starting features (base + chosen sublineage + chosen choice groups), deduplicated
    const rawActiveStarting = [
      ...lineageParsed.baseStartingFeatures,
      ...sublineageFeatures,
      ...selectedChoiceFeatures,
    ].filter(Boolean);
    const seenStartingIds = new Set();
    const activeStartingFeatures = [];
    for (const feat of rawActiveStarting) {
      const key = String(feat.id || feat._id || feat.name || "").toLowerCase().trim();
      if (key && !seenStartingIds.has(key)) {
        seenStartingIds.add(key);
        activeStartingFeatures.push(feat);
      }
    }
    this.data.lineageStartingFeatures = activeStartingFeatures;

    // Unique feature count
    const uniqueCount = lineageParsed.uniqueCount;
    this.data.lineageUniqueCount = uniqueCount;

    // Ensure selectedUniqueFeatureIds is an array
    if (!Array.isArray(this.data.selectedUniqueFeatureIds)) {
      this.data.selectedUniqueFeatureIds = this.data.selectedFeatureId ? [this.data.selectedFeatureId] : [];
    }

    // Evaluate availability for unique lineage features list ONLY on Step 1
    const lineageUniqueFeatures = this.currentStep === 1
      ? (lineageParsed.uniqueFeatures || []).map(feature => {
          const avail = checkTalentAvailability(feature, [selectedLineage, ...activeStartingFeatures], {
            effectiveLevel: 1,
            attributes: this.data.attributes,
          });
          const fId = feature.id || feature._id;
          return {
            id: fId,
            name: feature.name,
            img: resolveItemIcon(feature, feature.img, "feature"),
            description: feature.system?.description?.value ?? feature.system?.description ?? "",
            isAvailable: avail.isAvailable,
            missingPrereqs: avail.missingPrereqs,
            prereqTooltip: avail.prereqTooltip,
            isSelected: this.data.selectedUniqueFeatureIds.includes(fId),
          };
        })
      : [];

    const selectedUniqueFeatures = this.data.selectedUniqueFeatureIds
      .map(id => (this.data.allLineageDocs || []).find(d => (d.id || d._id) === id))
      .filter(Boolean);

    // Keep legacy single-selection property in sync
    this.data.selectedFeatureId = this.data.selectedUniqueFeatureIds[0] || null;

    // Calculate attribute bonuses from lineage + active starting features + all selected unique features
    const lineageBonusData = parseLineageAttributeBonusSources(selectedLineage, activeStartingFeatures, selectedUniqueFeatures);
    this.data.bonusAttributePoints = lineageBonusData.total;
    this.data.bonusAttributeSources = lineageBonusData.sources;
    const bonusAttributeSourcesTooltip = lineageBonusData.sources.map(s => `${s.name} (+${s.points})`).join(", ");

    // Milestone text
    const lineageMilestones = parseLineageMilestones(selectedLineage);

    // Selected Background Data
    const selectedBackground = this.data.backgrounds.find(b => b.id === this.data.selectedBackgroundId);
    if (selectedBackground && !selectedBackground._cachedParsed) {
      selectedBackground._cachedParsed = parseBackgroundData(selectedBackground);
    }
    const parsedBackground = selectedBackground ? selectedBackground._cachedParsed : null;
    if (parsedBackground?.startingGear) {
      for (const gear of parsedBackground.startingGear) {
        if (!gear.img) gear.img = resolveEquipmentIcon(gear.name, null, "gear");
      }
    }
    const selectedBackgroundDesc = selectedBackground
      ? String(selectedBackground.system?.description?.value ?? selectedBackground.system?.description ?? "")
      : "";
    const backgroundRequirementWarnings = [];
    if (parsedBackground?.requirements) {
      const reqs = parsedBackground.requirements;
      if (reqs.lineages?.length > 0) {
        const selLinBase = String(selectedLineage?.name || "").toLowerCase().replace(/\s*lineage$/i, "").trim();
        const selSubLower = String(this.data.selectedSublineageName || "").toLowerCase().trim();
        const matched = reqs.lineages.some(reqLin =>
          selLinBase === reqLin || selLinBase.includes(reqLin) || selSubLower === reqLin || selSubLower.includes(reqLin)
        );
        if (!matched) {
          const reqList = reqs.lineages.map(l => l.charAt(0).toUpperCase() + l.slice(1)).join(" or ");
          backgroundRequirementWarnings.push(`Requires ${reqList} lineage (current: ${selectedLineage?.name || "None"}).`);
        }
      }
      for (const attrReq of reqs.attributes || []) {
        const curVal = Number(this.data.attributes?.[attrReq.key] ?? 0);
        if (curVal < attrReq.min) {
          backgroundRequirementWarnings.push(`Requires ${attrReq.label} (current: ${curVal >= 0 ? "+" : ""}${curVal}).`);
        }
      }
      if (backgroundRequirementWarnings.length === 0 && reqs.raw && reqs.lineages.length === 0 && reqs.attributes.length === 0) {
        backgroundRequirementWarnings.push(`Requirement: ${reqs.raw}`);
      }
    }
    const encouragedTag = (parsedBackground?.encouragedProfessions?.tag || "").trim().toLowerCase();

    // Backgrounds with No Professional Experience (e.g. Urchin) do not choose a profession at level 1
    if (parsedBackground?.hasNoProfession) {
      this.data.selectedProfessionId = null;
      this.data.professionConfirmed = true;
    }

    // Helper to evaluate if profession is encouraged by background
    const isEncouragedProfession = (profession) => {
      if (!parsedBackground || !this.data.backgroundConfirmed) return false;
      return this._isProfessionEncouraged(profession, parsedBackground);
    };

    // Professions sorted: only build full list on Step 4!
    const availableProfessions = (this.currentStep === 4 && parsedBackground && this.data.backgroundConfirmed)
      ? this.data.professions.map(profession => {
          const isEncouraged = isEncouragedProfession(profession);
          const pId = profession.id || profession._id;
          if (!profession._cachedParsed) profession._cachedParsed = parseProfessionData(profession);
          if (!profession._cachedImg) profession._cachedImg = resolveItemIcon(profession, profession.img, "profession");
          const parsed = profession._cachedParsed;
          return {
            id: pId,
            _id: pId,
            name: profession.name,
            displayName: parsed.name || profession.name.replace(/\s*profession$/i, "").trim(),
            img: profession._cachedImg,
            system: profession.system,
            isEncouraged,
            parsed,
          };
        }).sort((a, b) => (b.isEncouraged ? 1 : 0) - (a.isEncouraged ? 1 : 0))
      : [];

    // Selected Profession Data
    const selectedProfession = this.data.professions.find(p => p.id === this.data.selectedProfessionId);
    const selectedProfessionIsEncouraged = selectedProfession ? isEncouragedProfession(selectedProfession) : false;
    if (selectedProfession && !selectedProfession._cachedParsed) {
      selectedProfession._cachedParsed = parseProfessionData(selectedProfession);
    }
    const parsedProfession = selectedProfession ? selectedProfession._cachedParsed : null;
    if (parsedProfession?.startingGear) {
      for (const gear of parsedProfession.startingGear) {
        if (!gear.img) gear.img = resolveEquipmentIcon(gear.name, null, "gear");
      }
    }
    const professionRankItems = (this.currentStep === 4 && selectedProfession)
      ? (this.data.allBopsDocs || []).filter(item => String(item.name || "").toLowerCase().startsWith(`${selectedProfession.name.toLowerCase().replace(/ profession$/, "")}: rank 1`))
          .sort((a, b) => a.name.localeCompare(b.name))
      : [];
    const hasRank1ProfessionPaths = Boolean(parsedProfession?.pathSelectionRank === 1 && parsedProfession?.paths?.length > 0);
    const hasFutureProfessionPaths = Boolean(parsedProfession?.pathSelectionRank > 1 && parsedProfession?.paths?.length > 0);
    const selectedProfessionPath = (parsedProfession?.paths || []).find(p => p.id === this.data.selectedProfessionPathId) || null;

    // Knave dual-profession: second profession
    const isDualProfession = Boolean(parsedBackground?.dualProfession);
    const availableProfessions2 = (this.currentStep === 4 && isDualProfession && this.data.backgroundConfirmed)
      ? availableProfessions.filter(p => p.id !== this.data.selectedProfessionId)
      : [];
    const selectedProfession2 = isDualProfession
      ? this.data.professions.find(p => p.id === this.data.selectedProfessionId2)
      : null;
    const selectedProfession2IsEncouraged = selectedProfession2 ? isEncouragedProfession(selectedProfession2) : false;
    if (selectedProfession2 && !selectedProfession2._cachedParsed) {
      selectedProfession2._cachedParsed = parseProfessionData(selectedProfession2);
    }
    const parsedProfession2 = selectedProfession2 ? selectedProfession2._cachedParsed : null;
    if (parsedProfession2?.startingGear) {
      for (const gear of parsedProfession2.startingGear) {
        if (!gear.img) gear.img = resolveEquipmentIcon(gear.name, null, "gear");
      }
    }
    const professionRankItems2 = (this.currentStep === 4 && selectedProfession2)
      ? (this.data.allBopsDocs || []).filter(item => String(item.name || "").toLowerCase().startsWith(`${selectedProfession2.name.toLowerCase().replace(/ profession$/, "")}: rank 1`))
          .sort((a, b) => a.name.localeCompare(b.name))
      : [];
    const hasRank1ProfessionPaths2 = Boolean(parsedProfession2?.pathSelectionRank === 1 && parsedProfession2?.paths?.length > 0);
    const hasFutureProfessionPaths2 = Boolean(parsedProfession2?.pathSelectionRank > 1 && parsedProfession2?.paths?.length > 0);
    const selectedProfessionPath2 = (parsedProfession2?.paths || []).find(p => p.id === this.data.selectedProfessionPathId2) || null;

    // Search filter helper
    const matchesSearch = (document, query) => {
      if (!query) return true;
      if (!document._cachedSearchText) {
        document._cachedSearchText = `${document?.name || ""} ${document?.system?.description?.value || document?.system?.description || document?.description || ""}`
          .replace(/<[^>]+>/g, " ").toLowerCase();
      }
      return document._cachedSearchText.includes(query.trim().toLowerCase());
    };

    const filteredLineages = this.currentStep === 1
      ? this.data.lineages.filter(item => matchesSearch(item, this.data.searches.lineage))
      : [];
    const filteredBackgrounds = this.currentStep === 4
      ? this.data.backgrounds
          .map(bg => {
            const bgId = bg.id || bg._id;
            if (!bg._cachedImg) bg._cachedImg = resolveItemIcon(bg, bg.img, "background");
            return {
              id: bgId,
              _id: bgId,
              name: bg.name,
              img: bg._cachedImg,
              system: bg.system,
              _cachedSearchText: bg._cachedSearchText,
            };
          })
          .filter(item => matchesSearch(item, this.data.searches.background))
      : [];
    const filteredProfessions = this.currentStep === 4
      ? availableProfessions.filter(item => matchesSearch(item, this.data.searches.profession))
      : [];

    // Known features/talents for prerequisite checking in Step 5
    const knownItemsForPrereq = [
      selectedLineage,
      ...activeStartingFeatures,
      ...selectedUniqueFeatures,
      selectedBackground,
      selectedProfession,
      selectedProfession2,
    ].filter(Boolean);

    // Selected Talent Data
    const selectedTalent = this.data.talents.find(t => t.id === this.data.selectedTalentId);
    if (selectedTalent && !selectedTalent._cachedParsed) {
      selectedTalent._cachedParsed = parseTalentData(selectedTalent);
    }
    const parsedTalent = selectedTalent ? selectedTalent._cachedParsed : null;

    // Only build Step 5 talent stacks, extra talents, and spell lists when on Step 5!
    let talentGroups = [];
    let filteredTalentGroups = [];
    let extraTalentOptions = [];
    let filteredSpells = [];

    if (this.currentStep === 5) {
      if (!this._groupedTalents) {
        this._groupedTalents = groupTalentsByStack(this.data.talents);
      }

      const talentStacks = this._groupedTalents
        .map(stack => ({
          stackName: stack.stackName,
          stackKey: stack.stackKey,
          items: stack.talents
            .map(t => {
              const avail = checkTalentAvailability(t, knownItemsForPrereq, {
                effectiveLevel: 1,
                attributes: this.data.attributes,
              });
              if (!avail.isAvailable) return null;

              if (!t._cachedParsed) t._cachedParsed = parseTalentData(t);
              if (!t._cachedImg) t._cachedImg = resolveItemIcon(t, t.img, "talent");
              if (t._cachedShortDesc === undefined) {
                const descRaw = t.system?.description?.value ?? t.system?.description ?? "";
                const descClean = descRaw.replace(/<[^>]+>/g, " ").trim();
                t._cachedDescRaw = descRaw;
                t._cachedShortDesc = descClean.length > 135 ? descClean.substring(0, 132) + "..." : descClean;
              }

              return {
                id: t.id,
                name: t.name,
                img: t._cachedImg,
                description: t._cachedDescRaw,
                shortDesc: t._cachedShortDesc,
                isAvailable: true,
                missingPrereqs: avail.missingPrereqs,
                prereqTooltip: avail.prereqTooltip,
                parsed: t._cachedParsed,
                _cachedSearchText: t._cachedSearchText,
              };
            })
            .filter(Boolean),
        }))
        .filter(stack => stack.items.length > 0);

      talentGroups = [
        {
          categoryKey: "specialization",
          categoryTitle: "Specialization Stacks",
          label: "Specialization Stacks",
          categoryIcon: "fas fa-shield-halved",
          stacks: talentStacks.filter(s => !s.stackKey.includes("magic")),
        },
        {
          categoryKey: "magic",
          categoryTitle: "Magic Entry Stacks",
          label: "Magic Entry Stacks",
          categoryIcon: "fas fa-wand-magic-sparkles",
          stacks: talentStacks.filter(s => s.stackKey.includes("magic")),
        },
      ].filter(g => g.stacks.length > 0);

      const talentQuery = this.data.searches.talent.toLowerCase().trim();
      filteredTalentGroups = talentQuery
        ? talentGroups.map(group => ({
            ...group,
            stacks: group.stacks.map(stack => ({
              ...stack,
              items: stack.items.filter(item => matchesSearch(item, talentQuery)),
            })).filter(stack => stack.items.length > 0),
          })).filter(group => group.stacks.length > 0)
        : talentGroups;

      const stackTag = (parsedTalent?.magicStackTag || "").toLowerCase().replace(/\s*magic\s*$/i, "").trim();
      const isDocOfStack = (doc, tag) => {
        if (!tag) return true;
        if (doc.type === "spell") {
          const lib = getSpellLibraryEntry(doc);
          if (lib) return lib.sourceKey === tag;
        }
        const tName = (doc.name || "").toLowerCase();
        const tDesc = (doc.system?.description?.value ?? doc.system?.description ?? "").toLowerCase();
        const tSrc = String(doc.system?.magicSource || "").toLowerCase().replace(/^mythcraft\.(item|item)\.spell\.source\./i, "");
        const tCat = String(doc.system?.category || "").toLowerCase();
        const chain = doc._folderChain || [];
        const inChain = chain.some(f => f.toLowerCase().includes(tag));
        const inTags = this._hasTag(doc.system?.tags, tag) || this._hasTag(doc.system?.tag, tag);
        return inChain || inTags || tSrc.includes(tag) || tCat.includes(tag) || tName.includes(tag) || tDesc.includes(`${tag} magic`) || tDesc.includes(`tag: ${tag}`) || tDesc.includes(`[${tag}]`);
      };

      extraTalentOptions = selectedTalent && parsedTalent?.extraStackTalents
        ? this.data.talents
            .filter(t => t.id !== selectedTalent.id && isDocOfStack(t, stackTag))
            .map(t => {
              const avail = checkTalentAvailability(t, [...knownItemsForPrereq, selectedTalent], {
                effectiveLevel: 1,
                attributes: this.data.attributes,
              });
              if (!avail.isAvailable) return null;
              if (!t._cachedImg) t._cachedImg = resolveItemIcon(t, t.img, "talent");
              return {
                id: t.id,
                name: t.name,
                img: t._cachedImg,
                isAvailable: true,
                missingPrereqs: avail.missingPrereqs,
                prereqTooltip: avail.prereqTooltip,
              };
            })
            .filter(Boolean)
            .sort((a, b) => a.name.localeCompare(b.name))
        : [];

      const rawFilteredSpells = (parsedTalent?.isMagicEntry && stackTag)
        ? this.data.availableSpells.filter(s => isDocOfStack(s, stackTag) && matchesSearch(s, this.data.searches.spell))
        : this.data.availableSpells.filter(s => matchesSearch(s, this.data.searches.spell));

      filteredSpells = rawFilteredSpells.map(s => {
        const sId = s.id || s._id;
        if (!s._cachedImg) s._cachedImg = resolveItemIcon(s, s.img, "spell");
        return {
          id: sId,
          _id: sId,
          name: s.name,
          system: s.system,
          img: s._cachedImg,
        };
      });
    }

    // Active lineage features for skill bonus parsing (deduplicated)
    const seenLineageFeatIds = new Set();
    const activeLineageFeatures = [];
    for (const f of [...(activeStartingFeatures || []), ...selectedUniqueFeatures].filter(Boolean)) {
      const k = String(f.id || f._id || f.name || "").toLowerCase().trim();
      if (k && !seenLineageFeatIds.has(k)) {
        seenLineageFeatIds.add(k);
        activeLineageFeatures.push(f);
      }
    }

    const parsedFeatureSkillData = activeLineageFeatures.map(f => parseFeatureSkillData(f));
    const lineageSkillPool = parsedFeatureSkillData.reduce((sum, f) => sum + f.points, 0);
    const lineageSkillCaps = parsedFeatureSkillData.filter(f => f.points > 0).map(f => f.perSkillCap || 4);
    const lineageSkillCap = lineageSkillCaps.length > 0 ? Math.max(...lineageSkillCaps) : 4;
    const lineageSkillSourceNames = parsedFeatureSkillData.filter(f => f.points > 0).map(f => f.name);
    const fixedLineageSkills = parsedFeatureSkillData.flatMap(f => f.fixedSkills || []);

    if (!this.data.allocatedLineageSkills) this.data.allocatedLineageSkills = {};
    const lineageSkillSpent = Object.values(this.data.allocatedLineageSkills).reduce((sum, v) => sum + (Number(v) || 0), 0);
    const lineageSkillRemaining = lineageSkillPool - lineageSkillSpent;

    // Build merged lineage skill categories when a lineage/sublineage feature grants bonus skill points
    const lineageCategoryMap = new Map();
    for (const fData of parsedFeatureSkillData) {
      if (fData.points <= 0) continue;
      for (const cat of fData.skillCategories || []) {
        const catKey = cat.category.toLowerCase().trim();
        if (!lineageCategoryMap.has(catKey)) {
          lineageCategoryMap.set(catKey, { category: cat.category, skillsMap: new Map() });
        }
        const entry = lineageCategoryMap.get(catKey);
        for (const sk of cat.skills || []) {
          const skKey = sk.name.toLowerCase().trim();
          if (!entry.skillsMap.has(skKey)) {
            entry.skillsMap.set(skKey, {
              ...sk,
              cap: fData.perSkillCap || lineageSkillCap,
              value: Number(this.data.allocatedLineageSkills[sk.name] ?? 0),
            });
          }
        }
      }
    }
    const lineageSkillCategories = Array.from(lineageCategoryMap.values()).map(c => ({
      category: c.category,
      skills: Array.from(c.skillsMap.values()),
    }));

    // Background skill allocator calculations (strictly tied to BACKGROUND_CANON_DATA)
    const backgroundSkillSpent = Object.values(this.data.allocatedSkills).reduce((sum, v) => sum + (Number(v) || 0), 0);
    const backgroundSkillPool = parsedBackground?.skillPoints ?? 12;
    const backgroundSkillRemaining = backgroundSkillPool - backgroundSkillSpent;
    const effectivePerSkillCap = parsedBackground?.perSkillCap ?? 4;
    const backgroundTaggedCaps = parsedBackground?.taggedCaps
      ? Object.entries(parsedBackground.taggedCaps).map(([tagKey, capVal]) => ({
          tag: tagKey.charAt(0).toUpperCase() + tagKey.slice(1),
          cap: capVal,
        }))
      : [];

    // Decorate parsedBackground.skillCategories with strict background per-skill caps and current allocated values
    if (parsedBackground?.skillCategories) {
      for (const cat of parsedBackground.skillCategories) {
        for (const sk of cat.skills) {
          sk.isFeatureBonus = false;
          sk.cap = getBackgroundSkillCap(parsedBackground, sk.name, cat.category);
          sk.value = Number(this.data.allocatedSkills[sk.name] ?? 0);
        }
      }
    }

    const hpData = getEnduranceThreshold(this.data.attributes.end || 0);
    const setHpValue = 10 + 1 + (1 * hpData.setHp);
    const calculatedAp = calculateApMax(Number(this.data.attributes.cor) || 0);

    const allocatedSkillsList = Object.entries(this.data.allocatedSkills || {})
      .filter(([, pts]) => Number(pts) > 0)
      .map(([name, value]) => ({ name, value: Number(value) }));

    const allocatedLineageSkillsList = Object.entries(this.data.allocatedLineageSkills || {})
      .filter(([, pts]) => Number(pts) > 0)
      .map(([name, value]) => ({ name, value: Number(value) }));

    const selectedExtraTalents = (this.data.selectedExtraTalentIds || [])
      .map(id => {
        const doc = (this.data.talents || []).find(t => (t.id || t._id) === id);
        return doc ? { id: doc.id || doc._id, name: doc.name, img: resolveItemIcon(doc, doc.img, "talent") } : null;
      })
      .filter(Boolean);

    const selectedSpells = (this.data.selectedSpellIds || [])
      .map(id => {
        const doc = (this.data.availableSpells || []).find(s => (s.id || s._id) === id);
        return doc ? { id: doc.id || doc._id, name: doc.name, img: resolveItemIcon(doc, doc.img, "spell") } : null;
      })
      .filter(Boolean);

    const maxUnlockedStep = Math.max(this.maxUnlockedStep || 1, this.currentStep);
    this.maxUnlockedStep = maxUnlockedStep;
    const hierarchyProgressPct = Math.round(((this.currentStep - 1) / 5) * 100);

    return {
      actor: this.actor,
      step: this.currentStep,
      stepIndex: this.currentStep - 1,
      maxUnlockedStep,
      hierarchyProgressPct,
      calculatedAp,
      allocatedSkillsList,
      allocatedLineageSkillsList,
      selectedExtraTalents,
      selectedSpells,
      data: this.data,
      levelCap,
      baseAttributePool,
      attributesList,
      pool,
      bonusAttributeSourcesTooltip,
      filteredLineages,
      filteredBackgrounds,
      filteredProfessions,
      selectedLineage,
      lineageParsed,
      baseStartingFeatures: (lineageParsed.baseStartingFeatures || []).map(f => ({
        id: f.id || f._id,
        name: f.name,
        img: resolveItemIcon(f, f.img, "feature"),
        description: f.system?.description?.value ?? f.system?.description ?? "",
      })),
      sublineages: (lineageParsed.sublineages || []).map(s => ({
        ...s,
        isSelected: s.name === this.data.selectedSublineageName,
        features: (s.features || []).map(f => ({
          id: f.id || f._id,
          name: f.name,
          img: resolveItemIcon(f, f.img, "feature"),
          description: f.system?.description?.value ?? f.system?.description ?? "",
        })),
      })),
      selectedSublineage: selectedSublineage ? {
        ...selectedSublineage,
        features: (selectedSublineage.features || []).map(f => ({
          id: f.id || f._id,
          name: f.name,
          img: resolveItemIcon(f, f.img, "feature"),
          description: f.system?.description?.value ?? f.system?.description ?? "",
        })),
      } : null,
      choiceGroups: choiceGroupsWithState,
      selectedChoiceFeatures,
      lineageStartingFeatures: activeStartingFeatures,
      activeStartingFeatures,
      uniqueFeatures: lineageUniqueFeatures,
      lineageUniqueFeatures,
      eligibleUniqueFeatures: lineageUniqueFeatures.filter(f => f.isAvailable),
      selectedUniqueFeatures: selectedUniqueFeatures.map(f => ({
        id: f.id || f._id,
        name: f.name,
        img: resolveItemIcon(f, f.img, "feature"),
        description: f.system?.description?.value ?? f.system?.description ?? "",
      })),
      selectedFeature: selectedUniqueFeatures[0] || null,
      hasSublineages: (lineageParsed.sublineages || []).length > 0,
      hasChoiceGroups: choiceGroupsWithState.length > 0,
      hasUniqueFeatures: lineageUniqueFeatures.length > 0 && uniqueCount > 0,
      uniqueCount,
      uniqueFeaturesRemaining: Math.max(0, uniqueCount - (this.data.selectedUniqueFeatureIds || []).length),
      lineageMilestones,
      selectedBackground,
      selectedBackgroundDesc,
      backgroundRequirementWarnings,
      parsedBackground,
      backgroundSkillSpent,
      backgroundSkillPool,
      backgroundSkillRemaining,
      effectivePerSkillCap,
      backgroundTaggedCaps,
      lineageSkillPool,
      lineageSkillCap,
      lineageSkillSpent,
      lineageSkillRemaining,
      lineageSkillSourceNames,
      lineageSkillCategories,
      fixedLineageSkills,
      availableProfessions,
      selectedProfession,
      selectedProfessionIsEncouraged,
      parsedProfession,
      professionRankItems,
      hasRank1ProfessionPaths,
      hasFutureProfessionPaths,
      selectedProfessionPath,
      isDualProfession,
      availableProfessions2,
      selectedProfession2,
      selectedProfession2IsEncouraged,
      parsedProfession2,
      professionRankItems2,
      hasRank1ProfessionPaths2,
      hasFutureProfessionPaths2,
      selectedProfessionPath2,
      selectedTalent,
      parsedTalent,
      talentGroups,
      filteredTalentGroups,
      extraTalentOptions,
      filteredSpells,
      magicAttributeOptions: getMagicAttributeOptions(this.data.magicAttribute),
      hpData,
      setHpValue,
      isLastStep: this.currentStep === 6,
      ccxEnabled: Boolean(getSetting("ccxEnabled", true)),
      ccxSoundEnabled: Boolean(getSetting("ccxSoundEnabled", true)),
      astralConstellationSvg: buildAstralConstellationSvg(
        this.currentStep,
        Math.max(this.maxUnlockedStep || 1, this.currentStep),
        ["Lineage", "Attributes", "Stats & HP", "Past & Calling", "Talents & Magic", "Character Overview"]
      ),
      attributeRadarSvg: (this.currentStep === 2 || this.currentStep === 3 || this.currentStep === 6)
        ? buildAttributeRadarSvg(attributesList, levelCap)
        : "",
    };
  }

  /** @inheritdoc */
  _onFirstRender(context, options) {
    super._onFirstRender?.(context, options);
    try {
      const ccxEnabled = Boolean(getSetting("ccxEnabled", true));
      if (ccxEnabled) {
        const vw = Math.max(1024, (globalThis.innerWidth || 1600) - 24);
        const vh = Math.max(700, (globalThis.innerHeight || 960) - 24);
        this.setPosition({
          width: vw,
          height: vh,
          left: 12,
          top: 12,
        });
      } else {
        this.setPosition({
          width: 960,
          height: 780,
        });
      }
    } catch (_) {}
  }

  /** @inheritdoc */
  _preRender(context, options) {
    if (!this._savedScrolls) this._savedScrolls = new Map();
    if (this.element) {
      const scrollEls = this.element.querySelectorAll(".wizard-body-content, .wizard-step-panel, .ccx-stage-scroll, .ccx-hierarchy-scroll, .skill-categories-allocator, .bops-selection-grid, .lineage-selection-grid");
      for (const el of scrollEls) {
        const key = el.dataset.stage ? `stage-${el.dataset.stage}` : el.className;
        this._savedScrolls.set(key, el.scrollTop);
      }

      // If switching stages, snapshot the outgoing stage slide for a smooth horizontal pan
      if ((this._lastStep || this.currentStep) !== this.currentStep) {
        const curSlide = this.element.querySelector(".ccx-stage-slide.is-active");
        if (curSlide) {
          this._outgoingStageClone = curSlide.cloneNode(true);
          this._outgoingStageClone.classList.remove("is-active");
          this._outgoingStageClone.classList.add("is-outgoing-clone");
          this._outgoingStageClone.setAttribute("aria-hidden", "true");
        }
      }
    }
    return super._preRender?.(context, options);
  }

  /** @inheritdoc */
  _onRender(context, options) {
    super._onRender?.(context, options);

    // Initialize 60fps Particle Canvas & 3D Holographic Card / Sound effects
    if (this.element) {
      this._particleSystem = setupCcxParticles(this.element);
      attachCcxInteractiveEffects(this.element, this._particleSystem);
    }

    // Smooth camera pan transition ONLY when switching stages
    const track = this.element?.querySelector(".ccx-camera-track");
    const prevIdx = (this._lastStep || this.currentStep) - 1;
    const nextIdx = this.currentStep - 1;
    if (track && prevIdx !== nextIdx) {
      const usePan = Boolean(getSetting("ccxEnabled", true)) && Boolean(getSetting("ccxConstellationPan", true));
      CcxSound.playStagePan();
      triggerStageCalloutBanner(this.element, this.currentStep);
      const outgoing = this._outgoingStageClone;
      this._outgoingStageClone = null;

      if (usePan && outgoing) {
        const goingForward = nextIdx > prevIdx;
        if (goingForward) {
          track.insertBefore(outgoing, track.firstChild);
          track.style.transition = "none";
          track.style.transform = "translate3d(0%, 0, 0)";
          void track.offsetWidth;
          track.style.transition = "transform 0.56s cubic-bezier(0.22, 1, 0.36, 1)";
          track.style.transform = "translate3d(-100%, 0, 0)";
        } else {
          track.appendChild(outgoing);
          track.style.transition = "none";
          track.style.transform = "translate3d(-100%, 0, 0)";
          void track.offsetWidth;
          track.style.transition = "transform 0.56s cubic-bezier(0.22, 1, 0.36, 1)";
          track.style.transform = "translate3d(0%, 0, 0)";
        }
        setTimeout(() => {
          if (outgoing.isConnected) outgoing.remove();
          if (track.isConnected) {
            track.style.transition = "none";
            track.style.transform = "none";
          }
        }, 580);
      }

      this._lastStep = this.currentStep;

      // Auto-scroll active hierarchy node into view inside the left hierarchy map
      const activeNode = this.element?.querySelector(`.ccx-h-node[data-step="${this.currentStep}"]`);
      if (activeNode) {
        activeNode.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    } else {
      this._outgoingStageClone = null;
    }

    // Restore scroll positions
    if (this._savedScrolls && this.element) {
      const scrollEls = this.element.querySelectorAll(".wizard-body-content, .wizard-step-panel, .ccx-stage-scroll, .ccx-hierarchy-scroll, .skill-categories-allocator, .bops-selection-grid, .lineage-selection-grid");
      for (const el of scrollEls) {
        const key = el.dataset.stage ? `stage-${el.dataset.stage}` : el.className;
        if (this._savedScrolls.has(key)) {
          el.scrollTop = this._savedScrolls.get(key);
        }
      }
    }

    // If a sub-section pan was requested (e.g. confirming background or selecting lineage/profession), smoothly pan to it
    if (this._pendingPanSelector && this.element) {
      const sel = this._pendingPanSelector;
      this._pendingPanSelector = null;
      requestAnimationFrame(() => {
        const targetEl = this.element?.querySelector(sel);
        if (targetEl) {
          targetEl.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      });
    }

    // Setup responsive live search listeners (debounced so typing never stutters on low-end CPUs)
    const searchInputs = this.element.querySelectorAll("input.wizard-search-input");
    searchInputs.forEach(input => {
      const searchKey = input.dataset.search;
      if (!searchKey) return;

      input.addEventListener("input", e => {
        this.data.searches[searchKey] = e.target.value;
        const cursorPos = e.target.selectionStart;
        if (this._searchDebounceTimer) clearTimeout(this._searchDebounceTimer);
        this._searchDebounceTimer = setTimeout(async () => {
          await this.render();
          const freshInput = this.element?.querySelector(`input.wizard-search-input[data-search="${searchKey}"]`);
          if (freshInput) {
            freshInput.focus();
            try { freshInput.setSelectionRange(cursorPos, cursorPos); } catch (_) {}
          }
        }, 140);
      });
    });

    // Sublineage select change listener
    const sublineageSelect = this.element.querySelector(".lineage-sublineage-select");
    if (sublineageSelect) {
      sublineageSelect.addEventListener("change", e => {
        this.data.selectedSublineageName = e.target.value || null;
        this.data.allocatedLineageSkills = {};
        this.render();
      });
    }

    // Choice groups select change listeners (e.g. Golem Primary Material & Life Source)
    const choiceSelects = this.element.querySelectorAll(".lineage-choice-select");
    choiceSelects.forEach(select => {
      select.addEventListener("change", e => {
        const groupKey = select.dataset.groupKey;
        if (!groupKey) return;
        if (!this.data.selectedLineageChoices) this.data.selectedLineageChoices = {};
        if (select.value) {
          this.data.selectedLineageChoices[groupKey] = select.value;
        } else {
          delete this.data.selectedLineageChoices[groupKey];
        }
        this.data.allocatedLineageSkills = {};
        this.render();
      });
    });

    // Magic attribute select change listener
    const magicAttrSelect = this.element.querySelector('select[name="magicAttr"]');
    if (magicAttrSelect) {
      magicAttrSelect.addEventListener("change", e => {
        this.data.magicAttribute = e.target.value;
      });
    }
  }

  /** @inheritdoc */
  _onClose(options) {
    if (this._searchDebounceTimer) clearTimeout(this._searchDebounceTimer);
    this._particleSystem?.destroy?.();
    this._particleSystem = null;
    return super._onClose?.(options);
  }

  _hasTag(rawTags, target) {
    if (!rawTags || !target) return false;
    const tgt = String(target).toLowerCase().trim();
    if (typeof rawTags === "string") {
      return rawTags.toLowerCase().split(/[,\s]+/).includes(tgt);
    }
    const values = Array.isArray(rawTags) ? rawTags : rawTags instanceof Set ? Array.from(rawTags) : typeof rawTags === "object" ? Object.values(rawTags) : [rawTags];
    return values.some(tag => {
      if (!tag) return false;
      if (typeof tag === "string") return tag.toLowerCase().trim() === tgt;
      return String(tag?.name || tag?.label || tag?.id || tag?.value || tag).toLowerCase().trim() === tgt;
    });
  }

  _isProfessionEncouraged(profession, parsedBackground) {
    if (!profession || !parsedBackground) return false;
    const pName = (profession.name || "").toLowerCase().replace(/ profession$/i, "").trim();

    // 0. Static library matching by background name or parsed background
    const bgName = String(this.data.backgrounds.find(b => b.id === this.data.selectedBackgroundId)?.name || "").toLowerCase().replace(/ background$/i, "").trim();
    const libEntry = BACKGROUND_ENCOURAGED_PROFESSIONS[bgName] || (parsedBackground?.encouragedProfessions?.tag ? Object.values(BACKGROUND_ENCOURAGED_PROFESSIONS).find(e => e.tag === parsedBackground.encouragedProfessions.tag) : null);
    if (libEntry) {
      if (libEntry.professions.has(pName)) return true;
      for (const p of libEntry.professions) {
        if (pName === p || pName.includes(p) || p.includes(pName)) return true;
      }
    }

    const tag = (parsedBackground?.encouragedProfessions?.tag || "").trim().toLowerCase();
    const pDesc = String(profession.system?.description?.value ?? profession.system?.description ?? "").toLowerCase();

    // 1. Tag match in system fields
    if (tag) {
      if (this._hasTag(profession.system?.tags, tag) ||
          this._hasTag(profession.system?.tag, tag) ||
          this._hasTag(profession.system?.occupationTag, tag) ||
          this._hasTag(profession.system?.occupation?.tag, tag)) {
        return true;
      }

      // 2. Tag match in name or description
      if (pName.includes(tag)) return true;
      if (pDesc.includes(`tag: ${tag}`) || pDesc.includes(`tags: ${tag}`) ||
          pDesc.includes(`[${tag}]`) || pDesc.includes(`${tag} tag`) ||
          pDesc.includes(`<strong>${tag}</strong>`) ||
          pDesc.includes(`tag</strong>: ${tag}`) ||
          pDesc.includes(`tag:</strong> ${tag}`) ||
          pDesc.includes(`tag: <em>${tag}</em>`)) {
        return true;
      }
    }

    // 3. Explicit UUID or name matches in background description
    const rawUuids = parsedBackground?.encouragedProfessions?.rawProfessionUuids || [];
    for (const ref of rawUuids) {
      const refName = (ref.name || "").toLowerCase().replace(/ profession$/i, "").trim();
      if (refName && (refName === pName || pName.includes(refName) || refName.includes(pName))) return true;
      if (ref.uuid && (ref.uuid.includes(profession.id) || (profession._id && ref.uuid.includes(profession._id)))) return true;
    }

    return false;
  }

  _getBaseAttributePool() {
    const coreKeys = new Set(["str", "dex", "end", "awr", "int", "cha", "lck", "cor"]);
    const customKeys = Object.keys(this.data.attributes).filter(k => !coreKeys.has(k.toLowerCase()));
    return 5 + customKeys.length;
  }

  static _toggleCardExpand(event, target) {
    event.preventDefault();
    event.stopPropagation();
    const card = target.closest(".wizard-selection-card, .bops-item-card, .talent-choice-card, .feature-detail-card");
    const cardId = card?.dataset.cardId;
    if (!cardId) return;
    if (this.data.expandedCardIds.has(cardId)) this.data.expandedCardIds.delete(cardId);
    else this.data.expandedCardIds.add(cardId);
    this.render();
  }

  static _setSearch(event, target) {
    const key = target.dataset.search;
    if (!key) return;
    this.data.searches[key] = target.value || "";
    this.render();
  }

  /* ─────────────────────────────────────────────────────────────────────────
   *  Action Handlers
   * ──────────────────────────────────────────────────────────────────────── */

  static _onNextStep(event, target) {
    // Step validation checks
    if (this.currentStep === 1) {
      if (!this.data.selectedLineageId) {
        ui.notifications.warn("Please select a Lineage before proceeding.");
        return;
      }
      const selectedLineage = this.data.lineages.find(l => l.id === this.data.selectedLineageId);
      const lineageParsed = (this._cachedLineageId === (this.data.selectedLineageId || null) && this._cachedLineageParsed)
        ? this._cachedLineageParsed
        : resolveLineageFeatures(selectedLineage, this.data.allLineageDocs || []);

      if (lineageParsed.sublineages.length > 0 && !this.data.selectedSublineageName) {
        ui.notifications.warn("Please choose a Sublineage before proceeding.");
        return;
      }
      for (const group of lineageParsed.choiceGroups) {
        if (!this.data.selectedLineageChoices?.[group.key]) {
          ui.notifications.warn(`Please choose an option for ${group.name} before proceeding.`);
          return;
        }
      }
      if (lineageParsed.uniqueCount > 0) {
        const selCount = (this.data.selectedUniqueFeatureIds || []).length;
        if (selCount < lineageParsed.uniqueCount) {
          ui.notifications.warn(`Please select ${lineageParsed.uniqueCount} Unique Feature${lineageParsed.uniqueCount > 1 ? "s" : ""} before proceeding.`);
          return;
        }
      }
    }

    if (this.currentStep === 2) {
      const basePool = this._getBaseAttributePool();
      const pool = calculateAttributePool(this.data.attributes, this.data.bonusAttributePoints, basePool);
      if (pool.remaining < 0) {
        ui.notifications.warn("You have allocated more attribute points than available. Please adjust before proceeding.");
        return;
      }
    }

    if (this.currentStep === 4) {
      if (!this.data.selectedBackgroundId) {
        ui.notifications.warn("Please select a Background before proceeding.");
        return;
      }
      const bg = this.data.backgrounds.find(b => b.id === this.data.selectedBackgroundId);
      const parsedBg = bg ? (bg._cachedParsed || (bg._cachedParsed = parseBackgroundData(bg))) : null;

      if (!parsedBg?.hasNoProfession) {
        if (!this.data.selectedProfessionId) {
          ui.notifications.warn("Please select a Profession before proceeding.");
          return;
        }
        const prof1 = this.data.professions.find(p => p.id === this.data.selectedProfessionId);
        const parsedProf1 = prof1 ? (prof1._cachedParsed || (prof1._cachedParsed = parseProfessionData(prof1))) : null;
        if (parsedProf1?.pathSelectionRank === 1 && parsedProf1?.paths?.length) {
          const selectedPath1 = parsedProf1.paths.find(p => p.id === this.data.selectedProfessionPathId);
          if (!selectedPath1) {
            ui.notifications.warn(`Please choose a Rank 1 specialization path for ${prof1.name} before proceeding.`);
            return;
          }
          if (selectedPath1.bonusSkillChoice && (this.data.selectedProfessionPathSkills || []).length !== selectedPath1.bonusSkillChoice.count) {
            ui.notifications.warn(`Please select ${selectedPath1.bonusSkillChoice.count} ${selectedPath1.bonusSkillChoice.label || "path bonus skill"} for ${selectedPath1.name} before proceeding.`);
            return;
          }
        }
        const neededChoices1 = parsedProf1?.choiceSkills?.count ?? 0;
        if (neededChoices1 > 0 && (this.data.selectedProfessionSkills || []).length < neededChoices1) {
          ui.notifications.warn(`Please select ${neededChoices1} choice skill${neededChoices1 > 1 ? "s" : ""} for ${prof1.name} before proceeding.`);
          return;
        }
      }

      if (parsedBg?.dualProfession) {
        if (!this.data.professionConfirmed) {
          ui.notifications.warn("Please select and confirm your first profession before proceeding.");
          return;
        }
        if (!this.data.selectedProfessionId2 || !this.data.professionConfirmed2) {
          ui.notifications.warn("The Knave background allows two professions. Please select and confirm your second profession before proceeding.");
          return;
        }
        if (this.data.selectedProfessionId2 === this.data.selectedProfessionId) {
          ui.notifications.warn("Your second profession must be different from your first.");
          return;
        }
        const prof2 = this.data.professions.find(p => p.id === this.data.selectedProfessionId2);
        const parsedProf2 = prof2 ? (prof2._cachedParsed || (prof2._cachedParsed = parseProfessionData(prof2))) : null;
        if (parsedProf2?.pathSelectionRank === 1 && parsedProf2?.paths?.length) {
          const selectedPath2 = parsedProf2.paths.find(p => p.id === this.data.selectedProfessionPathId2);
          if (!selectedPath2) {
            ui.notifications.warn(`Please choose a Rank 1 specialization path for ${prof2.name} before proceeding.`);
            return;
          }
          if (selectedPath2.bonusSkillChoice && (this.data.selectedProfessionPathSkills2 || []).length !== selectedPath2.bonusSkillChoice.count) {
            ui.notifications.warn(`Please select ${selectedPath2.bonusSkillChoice.count} ${selectedPath2.bonusSkillChoice.label || "path bonus skill"} for ${selectedPath2.name} before proceeding.`);
            return;
          }
        }
        const neededChoices2 = parsedProf2?.choiceSkills?.count ?? 0;
        if (neededChoices2 > 0 && (this.data.selectedProfessionSkills2 || []).length < neededChoices2) {
          ui.notifications.warn(`Please select ${neededChoices2} choice skill${neededChoices2 > 1 ? "s" : ""} for ${prof2.name} before proceeding.`);
          return;
        }
      }
    }

    if (this.currentStep === 5) {
      if (!this.data.selectedTalentId) {
        ui.notifications.warn("Please select a starting talent before proceeding.");
        return;
      }
      const talent = this.data.talents.find(t => t.id === this.data.selectedTalentId);
      const parsed = talent ? (talent._cachedParsed || (talent._cachedParsed = parseTalentData(talent))) : null;
      if (parsed?.extraStackTalents > 0) {
        const selectedCount = (this.data.selectedExtraTalentIds || []).length;
        if (selectedCount < parsed.extraStackTalents) {
          const stackLabel = (parsed.magicStackTag || "magic").toUpperCase();
          ui.notifications.warn(`Please select ${parsed.extraStackTalents} additional talents from the ${stackLabel} stack before proceeding (${selectedCount}/${parsed.extraStackTalents} selected).`);
          return;
        }
      }
    }

    if (this.currentStep < 6) {
      this._lastStep = this.currentStep;
      this.currentStep++;
      this.maxUnlockedStep = Math.max(this.maxUnlockedStep || 1, this.currentStep);
      this.render();
    }
  }

  static _onPrevStep(event, target) {
    if (this.currentStep > 1) {
      this._lastStep = this.currentStep;
      this.currentStep--;
      this.render();
    }
  }

  static _onJumpToStep(event, target) {
    const targetStep = parseInt(target.dataset.step || target.closest("[data-step]")?.dataset.step, 10);
    if (!targetStep || targetStep === this.currentStep) return;

    // Allow jumping backwards freely, or jumping forward up to maxUnlockedStep (or 1 step ahead after validating current)
    if (targetStep < this.currentStep || targetStep <= (this.maxUnlockedStep || 1)) {
      this._lastStep = this.currentStep;
      this.currentStep = targetStep;
      this.render();
      return;
    }

    // If clicking the immediate next step in the hierarchy, run _onNextStep validation
    if (targetStep === this.currentStep + 1) {
      CharacterCreationWizard._onNextStep.call(this, event, target);
    } else {
      ui.notifications.info("Complete and confirm the current stage to unlock later stages in your build hierarchy.");
    }
  }

  static _onSelectLineage(event, target) {
    const id = target.dataset.lineageId;
    this.data.selectedLineageId = id;
    this.data.expandedCardIds.add(id);
    this.data.selectedSublineageName = null;
    this.data.selectedLineageChoices = {};
    this.data.selectedUniqueFeatureIds = [];
    this.data.selectedFeatureId = null;
    this.data.allocatedLineageSkills = {};
    this._pendingPanSelector = ".lineage-detail-box";
    this.render();
  }

  static _onSelectSublineage(event, target) {
    const val = target.value ?? target.dataset.sublineage;
    this.data.selectedSublineageName = val || null;
    this.data.allocatedLineageSkills = {};
    this.render();
  }

  static _onSelectLineageChoice(event, target) {
    const groupKey = target.dataset.groupKey;
    if (!groupKey) return;
    const val = target.value ?? target.dataset.choiceId;
    if (!this.data.selectedLineageChoices) this.data.selectedLineageChoices = {};
    if (val) {
      this.data.selectedLineageChoices[groupKey] = val;
    } else {
      delete this.data.selectedLineageChoices[groupKey];
    }
    this.data.allocatedLineageSkills = {};
    this.render();
  }

  static _onSelectLineageFeature(event, target) {
    const id = target.dataset.featureId || target.value;
    if (!id) return;

    const selectedLineage = this.data.lineages.find(l => l.id === this.data.selectedLineageId);
    const featureDoc = (this.data.allLineageDocs || []).find(d => (d.id || d._id) === id);
    if (featureDoc) {
      const avail = checkTalentAvailability(featureDoc, [selectedLineage, ...(this.data.lineageStartingFeatures || [])], {
        effectiveLevel: 1,
        attributes: this.data.attributes,
      });
      if (!avail.isAvailable) {
        ui.notifications.warn(avail.prereqTooltip || "Prerequisites not met for this feature.");
        return;
      }
    }

    const maxCount = Number(target.dataset.maxCount) || this.data.lineageUniqueCount || 1;
    let current = Array.isArray(this.data.selectedUniqueFeatureIds) ? [...this.data.selectedUniqueFeatureIds] : [];
    if (current.includes(id)) {
      current = current.filter(x => x !== id);
    } else {
      if (current.length >= maxCount) {
        if (maxCount === 1) {
          current = [id];
        } else {
          ui.notifications.warn(`You may only select ${maxCount} unique feature${maxCount > 1 ? "s" : ""}.`);
          return;
        }
      } else {
        current.push(id);
      }
    }
    this.data.selectedUniqueFeatureIds = current;
    this.data.selectedFeatureId = current[0] || null;
    this.data.allocatedLineageSkills = {};
    this.render();
  }

  static async _onViewTalent(event, target) {
    event.preventDefault();
    event.stopPropagation();
    const id = target.dataset.talentId || target.dataset.featureId;
    if (!id) return;
    const doc = (this.data.allLineageDocs || []).find(d => d.id === id) 
      || (this.data.talents || []).find(t => t.id === id)
      || (this.data.allBopsDocs || []).find(b => b.id === id);
    if (doc?.sheet?.render) {
      doc.sheet.render(true);
    }
  }

  static _onAdjustAttribute(event, target) {
    const attr = target.dataset.attr;
    const delta = parseInt(target.dataset.delta, 10);
    const cur = Number(this.data.attributes[attr] ?? 0);
    const levelCap = getAttributeLevelCap(1);

    const next = cur + delta;
    if (delta < 0 && next < -3) {
      ui.notifications.warn("Attributes cannot be reduced below -3 at level 1.");
      return;
    }
    if (delta > 0) {
      const basePool = this._getBaseAttributePool();
      const pool = calculateAttributePool(this.data.attributes, this.data.bonusAttributePoints, basePool);
      if (pool.remaining <= 0) {
        ui.notifications.warn("No remaining attribute points to spend.");
        return;
      }
      if (next > levelCap) {
        ui.notifications.warn(`Attributes cannot exceed +${levelCap} at level 1.`);
        return;
      }
    }

    this.data.attributes[attr] = next;
    this.render();
  }

  static _onSetHpMode(event, target) {
    this.data.hpMode = target.dataset.mode;
    this.render();
  }

  static _onSelectBackground(event, target) {
    const bgId = target.dataset.backgroundId || target.closest("[data-background-id]")?.dataset.backgroundId;
    const cardId = target.dataset.cardId || target.closest("[data-card-id]")?.dataset.cardId;
    this.data.selectedBackgroundId = bgId;
    if (cardId) this.data.expandedCardIds.add(cardId);
    this.data.allocatedSkills = {};
    this.data.backgroundConfirmed = Boolean(bgId);
    this.data.selectedProfessionId = null;
    this.data.professionConfirmed = false;
    this.data.selectedProfessionSkills = [];
    this.data.selectedProfessionPathId = null;
    this.data.selectedProfessionPathSkills = [];
    this.data.selectedProfessionId2 = null;
    this.data.professionConfirmed2 = false;
    this.data.selectedProfessionSkills2 = [];
    this.data.selectedProfessionPathId2 = null;
    this.data.selectedProfessionPathSkills2 = [];
    this.render();
  }

  static _onConfirmBackground(event, target) {
    event.preventDefault();
    this.data.backgroundConfirmed = Boolean(this.data.selectedBackgroundId);
    this._pendingPanSelector = ".skill-allocator-stage";
    this.render();
  }

  static _onAdjustSkill(event, target) {
    const skill = target.dataset.skill;
    const category = target.dataset.category || "";
    const delta = parseInt(target.dataset.delta, 10);
    const cur = Number(this.data.allocatedSkills[skill] ?? 0);
    const next = Math.max(0, cur + delta);

    const bg = this.data.backgrounds.find(b => b.id === this.data.selectedBackgroundId);
    const parsed = bg ? (bg._cachedParsed || (bg._cachedParsed = parseBackgroundData(bg))) : null;
    const cap = getBackgroundSkillCap(parsed, skill, category);
    const maxPool = parsed?.skillPoints ?? 12;

    if (delta > 0) {
      const currentSpent = Object.values(this.data.allocatedSkills).reduce((sum, v) => sum + (Number(v) || 0), 0);
      if (currentSpent >= maxPool) {
        ui.notifications.warn(`You have already spent all ${maxPool} available background skill points.`);
        return;
      }
      if (next > cap) {
        ui.notifications.warn(`"${skill}" is limited to a maximum of +${cap} points for your background.`);
        return;
      }
    }

    this.data.allocatedSkills[skill] = next;
    this.render();
  }

  static _onAdjustLineageSkill(event, target) {
    const skill = target.dataset.skill;
    const delta = parseInt(target.dataset.delta, 10);
    if (!this.data.allocatedLineageSkills) this.data.allocatedLineageSkills = {};
    const cur = Number(this.data.allocatedLineageSkills[skill] ?? 0);
    const next = Math.max(0, cur + delta);

    const rawActiveFeatures = [
      ...(this.data.lineageStartingFeatures || []),
      ...((this.data.selectedUniqueFeatureIds || []).map(id => (this.data.allLineageDocs || []).find(f => (f.id || f._id) === id))),
    ].filter(Boolean);
    const seenIds = new Set();
    const activeLineageFeatures = rawActiveFeatures.filter(f => {
      const id = f.id || f._id || f.name;
      if (seenIds.has(id)) return false;
      seenIds.add(id);
      return true;
    });
    const parsedFeatureSkillData = activeLineageFeatures.map(f => parseFeatureSkillData(f)).filter(f => f.points > 0);
    const maxPool = parsedFeatureSkillData.reduce((sum, f) => sum + f.points, 0);
    const skillLower = String(skill || "").toLowerCase().trim();
    const matchingFeature = parsedFeatureSkillData.find(f =>
      (f.skillCategories || []).some(cat => (cat.skills || []).some(s => String(s.name || "").toLowerCase().trim() === skillLower))
    );
    const caps = parsedFeatureSkillData.map(f => f.perSkillCap || 4);
    const cap = matchingFeature?.perSkillCap || (caps.length > 0 ? Math.max(...caps) : 4);

    if (delta > 0) {
      const currentSpent = Object.values(this.data.allocatedLineageSkills).reduce((sum, v) => sum + (Number(v) || 0), 0);
      if (currentSpent >= maxPool) {
        ui.notifications.warn(`You have already spent all ${maxPool} available lineage feature skill points.`);
        return;
      }
      if (next > cap) {
        ui.notifications.warn(`"${skill}" is limited to a maximum of +${cap} points from your lineage feature.`);
        return;
      }
    }

    this.data.allocatedLineageSkills[skill] = next;
    this.render();
  }

  static _onSetWealthMode(event, target) {
    this.data.wealthMode = target.dataset.mode;
    this.render();
  }

  static _onSelectProfession(event, target) {
    if (!this.data.selectedBackgroundId) return;
    const profId = target.dataset.professionId || target.closest("[data-profession-id]")?.dataset.professionId;
    const cardId = target.dataset.cardId || target.closest("[data-card-id]")?.dataset.cardId;
    this.data.selectedProfessionId = profId;
    if (profId && profId === this.data.selectedProfessionId2) {
      this.data.selectedProfessionId2 = null;
      this.data.professionConfirmed2 = false;
      this.data.selectedProfessionSkills2 = [];
      this.data.selectedProfessionPathId2 = null;
      this.data.selectedProfessionPathSkills2 = [];
    }
    if (cardId) this.data.expandedCardIds.add(cardId);
    this.data.selectedProfessionSkills = [];
    this.data.selectedProfessionPathId = null;
    this.data.selectedProfessionPathSkills = [];
    this.data.professionConfirmed = Boolean(profId);
    this._pendingPanSelector = ".profession-detail-subpanel";
    this.render();
  }

  static _onConfirmProfession(event, target) {
    event.preventDefault();
    this.data.professionConfirmed = Boolean(this.data.selectedProfessionId);
    this._pendingPanSelector = ".profession-detail-subpanel";
    this.render();
  }

  static _onToggleProfessionSkill(event, target) {
    const skillName = target.dataset.skill;
    const prof = this.data.professions.find(p => p.id === this.data.selectedProfessionId);
    const parsed = prof ? (prof._cachedParsed || (prof._cachedParsed = parseProfessionData(prof))) : null;
    const maxChoices = parsed?.choiceSkills?.count ?? 0;

    const idx = this.data.selectedProfessionSkills.indexOf(skillName);
    if (idx >= 0) {
      this.data.selectedProfessionSkills.splice(idx, 1);
    } else {
      if (this.data.selectedProfessionSkills.length >= maxChoices) {
        ui.notifications.warn(`You may only select ${maxChoices} choice skills.`);
        return;
      }
      this.data.selectedProfessionSkills.push(skillName);
    }
    this.render();
  }

  static _onSelectProfessionPath(event, target) {
    const pathId = target.dataset.pathId || target.closest("[data-path-id]")?.dataset.pathId;
    if (!pathId) return;
    if (this.data.selectedProfessionPathId !== pathId) {
      this.data.selectedProfessionPathSkills = [];
    }
    this.data.selectedProfessionPathId = pathId;
    this.render();
  }

  static _onToggleProfessionPathSkill(event, target) {
    const skillName = target.dataset.skill;
    if (!skillName) return;
    const prof = this.data.professions.find(p => p.id === this.data.selectedProfessionId);
    const parsed = prof ? (prof._cachedParsed || (prof._cachedParsed = parseProfessionData(prof))) : null;
    const selectedPath = (parsed?.paths || []).find(p => p.id === this.data.selectedProfessionPathId);
    const maxChoices = selectedPath?.bonusSkillChoice?.count ?? 0;
    if (maxChoices <= 0) return;

    if (!Array.isArray(this.data.selectedProfessionPathSkills)) {
      this.data.selectedProfessionPathSkills = [];
    }
    const idx = this.data.selectedProfessionPathSkills.indexOf(skillName);
    if (idx >= 0) {
      this.data.selectedProfessionPathSkills.splice(idx, 1);
    } else if (maxChoices === 1) {
      this.data.selectedProfessionPathSkills = [skillName];
    } else {
      if (this.data.selectedProfessionPathSkills.length >= maxChoices) {
        ui.notifications.warn(`You may only select ${maxChoices} path bonus skill${maxChoices > 1 ? "s" : ""}.`);
        return;
      }
      this.data.selectedProfessionPathSkills.push(skillName);
    }
    this.render();
  }

  // ── Knave dual-profession handlers ──────────────────────────────────────────

  static _onSelectProfession2(event, target) {
    if (!this.data.selectedBackgroundId) return;
    const id = target.dataset.professionId || target.closest("[data-profession-id]")?.dataset.professionId;
    const cardId = target.dataset.cardId || target.closest("[data-card-id]")?.dataset.cardId;
    // Must differ from the first profession
    if (id === this.data.selectedProfessionId) {
      ui.notifications.warn("Your second profession must be different from your first.");
      return;
    }
    this.data.selectedProfessionId2 = id;
    if (cardId) this.data.expandedCardIds.add(cardId);
    this.data.selectedProfessionSkills2 = [];
    this.data.selectedProfessionPathId2 = null;
    this.data.selectedProfessionPathSkills2 = [];
    this.data.professionConfirmed2 = Boolean(id);
    this.render();
  }

  static _onConfirmProfession2(event, target) {
    event.preventDefault();
    this.data.professionConfirmed2 = Boolean(this.data.selectedProfessionId2);
    this.render();
  }

  static _onToggleProfessionSkill2(event, target) {
    const skillName = target.dataset.skill;
    const prof = this.data.professions.find(p => p.id === this.data.selectedProfessionId2);
    const parsed = prof ? (prof._cachedParsed || (prof._cachedParsed = parseProfessionData(prof))) : null;
    const maxChoices = parsed?.choiceSkills?.count ?? 0;

    const idx = this.data.selectedProfessionSkills2.indexOf(skillName);
    if (idx >= 0) {
      this.data.selectedProfessionSkills2.splice(idx, 1);
    } else {
      if (this.data.selectedProfessionSkills2.length >= maxChoices) {
        ui.notifications.warn(`You may only select ${maxChoices} choice skills.`);
        return;
      }
      this.data.selectedProfessionSkills2.push(skillName);
    }
    this.render();
  }

  static _onSelectProfessionPath2(event, target) {
    const pathId = target.dataset.pathId || target.closest("[data-path-id]")?.dataset.pathId;
    if (!pathId) return;
    if (this.data.selectedProfessionPathId2 !== pathId) {
      this.data.selectedProfessionPathSkills2 = [];
    }
    this.data.selectedProfessionPathId2 = pathId;
    this.render();
  }

  static _onToggleProfessionPathSkill2(event, target) {
    const skillName = target.dataset.skill;
    if (!skillName) return;
    const prof = this.data.professions.find(p => p.id === this.data.selectedProfessionId2);
    const parsed = prof ? (prof._cachedParsed || (prof._cachedParsed = parseProfessionData(prof))) : null;
    const selectedPath = (parsed?.paths || []).find(p => p.id === this.data.selectedProfessionPathId2);
    const maxChoices = selectedPath?.bonusSkillChoice?.count ?? 0;
    if (maxChoices <= 0) return;

    if (!Array.isArray(this.data.selectedProfessionPathSkills2)) {
      this.data.selectedProfessionPathSkills2 = [];
    }
    const idx = this.data.selectedProfessionPathSkills2.indexOf(skillName);
    if (idx >= 0) {
      this.data.selectedProfessionPathSkills2.splice(idx, 1);
    } else if (maxChoices === 1) {
      this.data.selectedProfessionPathSkills2 = [skillName];
    } else {
      if (this.data.selectedProfessionPathSkills2.length >= maxChoices) {
        ui.notifications.warn(`You may only select ${maxChoices} path bonus skill${maxChoices > 1 ? "s" : ""}.`);
        return;
      }
      this.data.selectedProfessionPathSkills2.push(skillName);
    }
    this.render();
  }

  static _onSelectTalent(event, target) {
    const isLocked = target.classList.contains("locked") || target.dataset.locked === "true";
    if (isLocked) {
      const tooltip = target.dataset.tooltip || "Prerequisites not met";
      ui.notifications.warn(tooltip);
      return;
    }
    const talent = this.data.talents.find(t => t.id === target.dataset.talentId);
    const parsed = talent ? (talent._cachedParsed || (talent._cachedParsed = parseTalentData(talent))) : null;
    this.data.selectedTalentId = target.dataset.talentId;
    this.data.expandedCardIds.add(target.dataset.cardId);
    this.data.selectedExtraTalentIds = [];
    this.data.selectedSpellIds = [];
    if (parsed?.magicAttribute) {
      this.data.magicAttribute = parsed.magicAttribute;
    }
    this._pendingPanSelector = ".talent-detail-box";
    this.render();
  }

  static _onToggleExtraTalent(event, target) {
    const id = target.dataset.talentId;
    const talent = this.data.talents.find(t => t.id === this.data.selectedTalentId);
    const parsed = talent ? (talent._cachedParsed || (talent._cachedParsed = parseTalentData(talent))) : null;
    const maxExtra = parsed?.extraStackTalents ?? 2;

    const idx = this.data.selectedExtraTalentIds.indexOf(id);
    if (idx >= 0) {
      this.data.selectedExtraTalentIds.splice(idx, 1);
    } else {
      const extraItem = this.data.talents.find(t => t.id === id);
      if (extraItem && talent) {
        const selectedLineage = this.data.lineages.find(l => l.id === this.data.selectedLineageId);
        const selectedUniqueDocs = (this.data.selectedUniqueFeatureIds || [])
          .map(fid => (this.data.allLineageDocs || []).find(d => (d.id || d._id) === fid))
          .filter(Boolean);
        const selectedBg = this.data.backgrounds.find(b => b.id === this.data.selectedBackgroundId);
        const selectedProf = this.data.professions.find(p => p.id === this.data.selectedProfessionId);
        const selectedProf2 = this.data.professions.find(p => p.id === this.data.selectedProfessionId2);
        const knownItemsForPrereq = [
          selectedLineage,
          ...(this.data.lineageStartingFeatures || []),
          ...selectedUniqueDocs,
          selectedBg,
          selectedProf,
          selectedProf2,
          talent,
        ].filter(Boolean);
        const avail = checkTalentAvailability(extraItem, knownItemsForPrereq, {
          effectiveLevel: 1,
          attributes: this.data.attributes,
        });
        if (!avail.isAvailable) {
          ui.notifications.warn(avail.prereqTooltip || "Prerequisites not met for this talent.");
          return;
        }
      }

      if (this.data.selectedExtraTalentIds.length >= maxExtra) {
        ui.notifications.warn(`You may only select ${maxExtra} extra talents.`);
        return;
      }
      this.data.selectedExtraTalentIds.push(id);
    }
    this.render();
  }

  static _onToggleSpell(event, target) {
    const id = target.dataset.spellId;
    const idx = this.data.selectedSpellIds.indexOf(id);
    if (idx >= 0) {
      this.data.selectedSpellIds.splice(idx, 1);
    } else {
      this.data.selectedSpellIds.push(id);
    }
    this.render();
  }

  static _onSetMagicAttribute(event, target) {
    this.data.magicAttribute = target.value;
    this.render();
  }

  static async _onToggleCcxSound(event, target) {
    event.preventDefault();
    const cur = Boolean(getSetting("ccxSoundEnabled", true));
    await setSetting("ccxSoundEnabled", !cur);
    if (!cur) CcxSound.playConfirm();
    this.render();
  }

  static async _onFinalize(event, target) {
    if (this._isFinalizing) return;
    this._isFinalizing = true;

    try {
      // Re-validate Step 1 (Lineage)
      if (!this.data.selectedLineageId) {
        ui.notifications.warn("Please select a Lineage before completing character creation.");
        return;
      }
      const selectedLineage = this.data.lineages.find(l => l.id === this.data.selectedLineageId);
      const lineageParsed = (this._cachedLineageId === (this.data.selectedLineageId || null) && this._cachedLineageParsed)
        ? this._cachedLineageParsed
        : resolveLineageFeatures(selectedLineage, this.data.allLineageDocs || []);
      if (lineageParsed.sublineages.length > 0 && !this.data.selectedSublineageName) {
        ui.notifications.warn("Please choose a Sublineage before completing character creation.");
        return;
      }
      for (const group of lineageParsed.choiceGroups || []) {
        if (!this.data.selectedLineageChoices?.[group.key]) {
          ui.notifications.warn(`Please choose an option for ${group.name} before completing character creation.`);
          return;
        }
      }
      if (lineageParsed.uniqueCount > 0 && (this.data.selectedUniqueFeatureIds || []).length < lineageParsed.uniqueCount) {
        ui.notifications.warn(`Please select ${lineageParsed.uniqueCount} Unique Feature${lineageParsed.uniqueCount > 1 ? "s" : ""} before completing character creation.`);
        return;
      }

      // Re-validate Step 2 (Attributes)
      const basePool = this._getBaseAttributePool();
      const pool = calculateAttributePool(this.data.attributes, this.data.bonusAttributePoints, basePool);
      if (pool.remaining < 0) {
        ui.notifications.error("Attribute points are over-allocated. Please correct before completing.");
        return;
      }

      // Re-validate Step 4 (Background & Profession)
      if (!this.data.selectedBackgroundId) {
        ui.notifications.warn("Please select a Background before completing character creation.");
        return;
      }
      const bg = this.data.backgrounds.find(b => b.id === this.data.selectedBackgroundId);
      const parsedBg = bg ? (bg._cachedParsed || (bg._cachedParsed = parseBackgroundData(bg))) : null;
      if (!parsedBg?.hasNoProfession) {
        if (!this.data.selectedProfessionId) {
          ui.notifications.warn("Please select a Profession before completing character creation.");
          return;
        }
        const prof1 = this.data.professions.find(p => p.id === this.data.selectedProfessionId);
        const parsedProf1 = prof1 ? (prof1._cachedParsed || (prof1._cachedParsed = parseProfessionData(prof1))) : null;
        if (parsedProf1?.pathSelectionRank === 1 && parsedProf1?.paths?.length) {
          const selectedPath1 = parsedProf1.paths.find(p => p.id === this.data.selectedProfessionPathId);
          if (!selectedPath1) {
            ui.notifications.warn(`Please choose a Rank 1 specialization path for ${prof1.name} before completing character creation.`);
            return;
          }
          if (selectedPath1.bonusSkillChoice && (this.data.selectedProfessionPathSkills || []).length !== selectedPath1.bonusSkillChoice.count) {
            ui.notifications.warn(`Please select ${selectedPath1.bonusSkillChoice.count} ${selectedPath1.bonusSkillChoice.label || "path bonus skill"} for ${selectedPath1.name} before completing character creation.`);
            return;
          }
        }
      }
      if (parsedBg?.dualProfession) {
        if (!this.data.selectedProfessionId2 || this.data.selectedProfessionId2 === this.data.selectedProfessionId) {
          ui.notifications.warn("Please select two distinct Professions for the Knave background before completing character creation.");
          return;
        }
        const prof2 = this.data.professions.find(p => p.id === this.data.selectedProfessionId2);
        const parsedProf2 = prof2 ? (prof2._cachedParsed || (prof2._cachedParsed = parseProfessionData(prof2))) : null;
        if (parsedProf2?.pathSelectionRank === 1 && parsedProf2?.paths?.length) {
          const selectedPath2 = parsedProf2.paths.find(p => p.id === this.data.selectedProfessionPathId2);
          if (!selectedPath2) {
            ui.notifications.warn(`Please choose a Rank 1 specialization path for ${prof2.name} before completing character creation.`);
            return;
          }
          if (selectedPath2.bonusSkillChoice && (this.data.selectedProfessionPathSkills2 || []).length !== selectedPath2.bonusSkillChoice.count) {
            ui.notifications.warn(`Please select ${selectedPath2.bonusSkillChoice.count} ${selectedPath2.bonusSkillChoice.label || "path bonus skill"} for ${selectedPath2.name} before completing character creation.`);
            return;
          }
        }
      }

      // Re-validate Step 5 (Starting Talent)
      if (!this.data.selectedTalentId) {
        ui.notifications.warn("Please select a starting Talent before completing character creation.");
        return;
      }
      const talent = this.data.talents.find(t => t.id === this.data.selectedTalentId);
      const parsedTalent = talent ? (talent._cachedParsed || (talent._cachedParsed = parseTalentData(talent))) : null;
      if (parsedTalent?.extraStackTalents > 0) {
        const selectedCount = (this.data.selectedExtraTalentIds || []).length;
        if (selectedCount < parsedTalent.extraStackTalents) {
          const stackLabel = (parsedTalent.magicStackTag || "magic").toUpperCase();
          ui.notifications.warn(`Please select ${parsedTalent.extraStackTalents} additional talents from the ${stackLabel} stack before completing (${selectedCount}/${parsedTalent.extraStackTalents} selected).`);
          return;
        }
      }

      const linName = selectedLineage?.name || "Adventurer";
      const profName = this.data.professions.find(p => p.id === this.data.selectedProfessionId)?.name || "";
      const subtitle = `Level 1 ${linName}${profName ? ` • ${profName}` : ""}`;

      await playAwakeningFinaleSequence(this.element, this.actor, "HERO AWAKENED", subtitle);
      const createdItems = (await this.applyToActor()) || [];
      await this.close();
      ui.notifications.info(`Character Creation Complete for ${this.actor.name}!`);

      // Process talent grants, track picks, and talent skill-point allocations cleanly after close
      const actor = this.actor;
      for (const createdItem of createdItems) {
        if (!createdItem || (createdItem.type !== "talent" && createdItem.type !== "feature")) continue;
        const liveItem = actor.items?.get(createdItem.id) || createdItem;
        try {
          if (!isTalentGrantFullySatisfied(actor, liveItem)) {
            await TalentGrantDialog.processTalentGrantsAndPicks(actor, liveItem);
          }
        } catch (err) {
          console.error("mythcraft-essence-sheet | Error processing talent grants after wizard:", err);
        }
        try {
          const grant = getTalentSkillPointGrant(liveItem);
          const existingAlloc = liveItem.flags?.["mythcraft-essence-sheet"]?.skillAllocation;
          if (grant && (!existingAlloc || Object.keys(existingAlloc).length === 0)) {
            await TalentSkillAllocationDialog.promptAllocation(actor, liveItem, grant);
          }
        } catch (err) {
          console.error("mythcraft-essence-sheet | Error prompting talent skill allocation after wizard:", err);
        }
      }
    } finally {
      this._isFinalizing = false;
    }
  }

  /**
   * Applies all finalized selections directly onto the actor.
   */
  async applyToActor() {
    // Lazy-load Equipment Compendium only when applying character creation
    if (!this.data.allEquipmentDocs) {
      const packs = getAvailableCompendiums();
      this.data.allEquipmentDocs = await loadPacksDocuments(packs.equipment);
    }

    const updates = {
      "system.level": 1,
    };

    // Copy non-null numeric speeds from selectedLineage.system.baseSpeed
    const selectedLineage = this.data.selectedLineageId
      ? this.data.lineages.find(item => item.id === this.data.selectedLineageId)
      : null;
    if (selectedLineage?.system?.baseSpeed && typeof selectedLineage.system.baseSpeed === "object") {
      for (const [moveType, speedVal] of Object.entries(selectedLineage.system.baseSpeed)) {
        if (speedVal !== null && speedVal !== undefined && speedVal !== "" && Number.isFinite(Number(speedVal))) {
          updates[`system.movement.${moveType}`] = Number(speedVal);
        }
      }
    }

    for (const [attrKey, attrVal] of Object.entries(this.data.attributes)) {
      updates[`system.attributes.${attrKey}`] = attrVal || 0;
    }
    // Ensure both 'luck' and 'lck' are populated for system model and module compat
    const luckVal = this.data.attributes.luck ?? this.data.attributes.lck ?? 0;
    updates["system.attributes.luck"] = luckVal;
    updates["system.attributes.lck"] = luckVal;

    // 1. HP calculation
    const endVal = this.data.attributes.end || 0;
    const hpData = getEnduranceThreshold(endVal);
    let finalHp = 10 + 1 + (1 * hpData.setHp);

    if (this.data.hpMode === "roll") {
      if (hpData.die) {
        const roll = new Roll(`10 + 1 + 1${hpData.die}`);
        await roll.evaluate();
        finalHp = roll.total;
        await roll.toMessage({
          flavor: `${this.actor.name} — Starting Hit Points Roll (Level 1)`,
          speaker: ChatMessage.getSpeaker({ actor: this.actor }),
        });
      } else {
        finalHp = 10 + 1;
      }
    }

    updates["system.hp.max"] = finalHp;
    updates["system.hp.value"] = finalHp;
    updates["flags.mythcraft-essence-sheet.maxHp"] = finalHp;

    // 1b. Action Points (AP) calculation from Coordination (COR)
    const corVal = Number(this.data.attributes.cor) || 0;
    const maxAp = calculateApMax(corVal);
    updates["system.ap.max"] = maxAp;
    updates["system.ap.value"] = maxAp;

    // 2. Starting Wealth
    const bg = this.data.backgrounds.find(b => b.id === this.data.selectedBackgroundId);
    const parsedBg = bg ? (bg._cachedParsed || (bg._cachedParsed = parseBackgroundData(bg))) : null;
    let startingWealth = parsedBg?.startingWealth?.average || 104;

    if (this.data.wealthMode === "roll" && parsedBg?.startingWealth?.formula) {
      const wRoll = new Roll(parsedBg.startingWealth.formula);
      await wRoll.evaluate();
      startingWealth = wRoll.total;
      await wRoll.toMessage({
        flavor: `${this.actor.name} — Starting Wealth Roll`,
        speaker: ChatMessage.getSpeaker({ actor: this.actor }),
      });
    }

    // Use the configured primary currency key (defaults to "scillings" in the MythCraft system)
    const primaryCurrencyKey = getSetting("customCurrencyConfig", null)?.[1]?.key ?? "scillings";
    updates[`system.currency.${primaryCurrencyKey}`] = (Number(this.actor.system?.currency?.[primaryCurrencyKey]) || 0) + startingWealth;

    // 3. Skills mapping
    const skillListCfg = globalThis.mythcraft?.CONFIG?.skills?.list || CONFIG?.MYTHCRAFT?.skills?.list || {};
    const findSkillKey = (rawName) => {
      if (!rawName) return "";
      const clean = rawName.replace(/[\*\[\]]/g, " ").replace(/\s+/g, " ").trim();
      const lower = clean.toLowerCase();
      const slug = lower.replace(/[^a-z0-9]/g, "");
      for (const k of Object.keys(skillListCfg)) {
        if (k.toLowerCase() === lower || k.toLowerCase().replace(/[^a-z0-9]/g, "") === slug) return k;
      }
      const camel = lower.replace(/[^a-zA-Z0-9]+(.)/g, (m, chr) => chr.toUpperCase());
      return camel || lower;
    };

    const skillUpdates = {};
    for (const [sName, pts] of Object.entries(this.data.allocatedSkills)) {
      if (pts > 0) {
        const key = findSkillKey(sName);
        const curVal = Number(this.actor.system?.skills?.[key]?.value ?? this.actor.system?.skills?.[key]?.bonus ?? 0);
        skillUpdates[`system.skills.${key}.value`] = curVal + pts;
      }
    }

    // Apply allocated lineage feature skill points (e.g. Wood Elf Forest Steward, High Elf Celestial Lorist)
    for (const [sName, pts] of Object.entries(this.data.allocatedLineageSkills || {})) {
      if (pts > 0) {
        const key = findSkillKey(sName);
        if (key) {
          const curVal = Number(skillUpdates[`system.skills.${key}.value`] ?? this.actor.system?.skills?.[key]?.value ?? this.actor.system?.skills?.[key]?.bonus ?? 0);
          skillUpdates[`system.skills.${key}.value`] = curVal + pts;
        }
      }
    }

    // Apply fixed lineage feature skills (e.g. Plains Elf Keen Eye +4 Perceiving)
    const rawActiveLineageFeatures = [
      ...(this.data.lineageStartingFeatures || []),
      ...((this.data.selectedUniqueFeatureIds || []).map(id => (this.data.allLineageDocs || []).find(f => (f.id || f._id) === id))),
    ].filter(Boolean);
    const seenLineageIds = new Set();
    for (const feat of rawActiveLineageFeatures) {
      const fid = feat.id || feat._id || feat.name;
      if (seenLineageIds.has(fid)) continue;
      seenLineageIds.add(fid);
      const parsedFeatSkills = parseFeatureSkillData(feat);
      for (const fSkill of parsedFeatSkills.fixedSkills || []) {
        const key = findSkillKey(fSkill.name);
        if (key) {
          const curVal = Number(skillUpdates[`system.skills.${key}.value`] ?? this.actor.system?.skills?.[key]?.value ?? this.actor.system?.skills?.[key]?.bonus ?? 0);
          skillUpdates[`system.skills.${key}.value`] = curVal + fSkill.value;
        }
      }
    }

    // Apply fixed background skills (e.g. Knave +4 Savoir Faire)
    if (parsedBg?.fixedSkills?.length) {
      for (const fSkill of parsedBg.fixedSkills) {
        const key = findSkillKey(fSkill.name);
        if (key) {
          const curVal = Number(skillUpdates[`system.skills.${key}.value`] ?? this.actor.system?.skills?.[key]?.value ?? this.actor.system?.skills?.[key]?.bonus ?? 0);
          skillUpdates[`system.skills.${key}.value`] = curVal + fSkill.value;
        }
      }
    }

    // Profession skills
    const prof = this.data.professions.find(p => p.id === this.data.selectedProfessionId);
    const parsedProf = prof ? (prof._cachedParsed || (prof._cachedParsed = parseProfessionData(prof))) : null;
    const selectedPath = (parsedProf?.paths || []).find(p => p.id === this.data.selectedProfessionPathId) || null;
    if (parsedProf) {
      for (const fSkill of parsedProf.fixedSkills) {
        const key = findSkillKey(fSkill.name);
        const curVal = Number(skillUpdates[`system.skills.${key}.value`] ?? this.actor.system?.skills?.[key]?.value ?? 0);
        skillUpdates[`system.skills.${key}.value`] = curVal + fSkill.value;
      }
      for (const cSkill of this.data.selectedProfessionSkills) {
        const key = findSkillKey(cSkill);
        const curVal = Number(skillUpdates[`system.skills.${key}.value`] ?? this.actor.system?.skills?.[key]?.value ?? 0);
        skillUpdates[`system.skills.${key}.value`] = curVal + parsedProf.choiceSkills.value;
      }
      if (selectedPath) {
        for (const pfSkill of selectedPath.fixedSkills || []) {
          const key = findSkillKey(pfSkill.name);
          if (key) {
            const curVal = Number(skillUpdates[`system.skills.${key}.value`] ?? this.actor.system?.skills?.[key]?.value ?? 0);
            skillUpdates[`system.skills.${key}.value`] = curVal + pfSkill.value;
          }
        }
        if (selectedPath.bonusSkillChoice) {
          const pathBonusVal = Number(selectedPath.bonusSkillChoice.value) || 0;
          for (const pSkill of this.data.selectedProfessionPathSkills || []) {
            const key = findSkillKey(pSkill);
            if (key && pathBonusVal > 0) {
              const curVal = Number(skillUpdates[`system.skills.${key}.value`] ?? this.actor.system?.skills?.[key]?.value ?? 0);
              skillUpdates[`system.skills.${key}.value`] = curVal + pathBonusVal;
            }
          }
        }
      }
    }

    // Knave second profession skills
    const prof2 = parsedBg?.dualProfession ? this.data.professions.find(p => p.id === this.data.selectedProfessionId2) : null;
    const parsedProf2 = prof2 ? (prof2._cachedParsed || (prof2._cachedParsed = parseProfessionData(prof2))) : null;
    const selectedPath2 = (parsedProf2?.paths || []).find(p => p.id === this.data.selectedProfessionPathId2) || null;
    if (parsedProf2) {
      for (const fSkill of parsedProf2.fixedSkills) {
        const key = findSkillKey(fSkill.name);
        const curVal = Number(skillUpdates[`system.skills.${key}.value`] ?? this.actor.system?.skills?.[key]?.value ?? 0);
        skillUpdates[`system.skills.${key}.value`] = curVal + fSkill.value;
      }
      for (const cSkill of this.data.selectedProfessionSkills2) {
        const key = findSkillKey(cSkill);
        const curVal = Number(skillUpdates[`system.skills.${key}.value`] ?? this.actor.system?.skills?.[key]?.value ?? 0);
        skillUpdates[`system.skills.${key}.value`] = curVal + parsedProf2.choiceSkills.value;
      }
      if (selectedPath2) {
        for (const pfSkill of selectedPath2.fixedSkills || []) {
          const key = findSkillKey(pfSkill.name);
          if (key) {
            const curVal = Number(skillUpdates[`system.skills.${key}.value`] ?? this.actor.system?.skills?.[key]?.value ?? 0);
            skillUpdates[`system.skills.${key}.value`] = curVal + pfSkill.value;
          }
        }
        if (selectedPath2.bonusSkillChoice) {
          const pathBonusVal = Number(selectedPath2.bonusSkillChoice.value) || 0;
          for (const pSkill of this.data.selectedProfessionPathSkills2 || []) {
            const key = findSkillKey(pSkill);
            if (key && pathBonusVal > 0) {
              const curVal = Number(skillUpdates[`system.skills.${key}.value`] ?? this.actor.system?.skills?.[key]?.value ?? 0);
              skillUpdates[`system.skills.${key}.value`] = curVal + pathBonusVal;
            }
          }
        }
      }
    }

    // Background bonus skill for encouraged professions (first and/or second profession)
    const bgName = String(bg?.name || "").toLowerCase().replace(/ background$/i, "").trim();
    const libEntry = BACKGROUND_ENCOURAGED_PROFESSIONS[bgName];
    const bonusSkillName = libEntry?.bonusSkill || parsedBg?.encouragedProfessions?.bonusSkill;
    const bonusVal = Number(libEntry?.bonusValue ?? parsedBg?.encouragedProfessions?.bonusValue ?? 2);

    if (bonusSkillName) {
      let bonusApplied = false;

      if (prof && this._isProfessionEncouraged(prof, parsedBg)) {
        const bKey = findSkillKey(bonusSkillName);
        if (bKey) {
          const curVal = Number(skillUpdates[`system.skills.${bKey}.value`] ?? this.actor.system?.skills?.[bKey]?.value ?? 0);
          skillUpdates[`system.skills.${bKey}.value`] = curVal + bonusVal;
          bonusApplied = true;
        }
      }

      if (!bonusApplied && prof2 && this._isProfessionEncouraged(prof2, parsedBg)) {
        const bKey = findSkillKey(bonusSkillName);
        if (bKey) {
          const curVal = Number(skillUpdates[`system.skills.${bKey}.value`] ?? this.actor.system?.skills?.[bKey]?.value ?? 0);
          skillUpdates[`system.skills.${bKey}.value`] = curVal + bonusVal;
        }
      }
    }

    // 4. Magic Power Level, Spell Points & Magic Attribute
    const startingTalent = this.data.talents.find(t => t.id === this.data.selectedTalentId);
    const parsedStartingTalent = startingTalent ? (startingTalent._cachedParsed || (startingTalent._cachedParsed = parseTalentData(startingTalent))) : null;
    if (parsedStartingTalent?.isMagicEntry) {
      const spAmount = parsedStartingTalent.spBonus || 10;
      updates["system.sp.max"] = spAmount;
      updates["system.sp.value"] = spAmount;
      const stackTag = (parsedStartingTalent.magicStackTag || "").toLowerCase().replace(/\s*magic\s*$/i, "").trim();
      if (stackTag) {
        updates[`system.powerLevel.${stackTag}`] = parsedStartingTalent.magicPowerBonus || 1;
      }
      if (this.data.magicAttribute) {
        updates["flags.mythcraft-essence-sheet.magicAttribute"] = this.data.magicAttribute;
        updates["system.sp.attribute"] = this.data.magicAttribute;
        updates["system.attributes.magic"] = this.data.magicAttribute;
      }
    }

    Object.assign(updates, skillUpdates);

    // Apply actor updates
    await this.actor.update(updates);

    // 4. Inject Items (Lineage, Background, Profession, Talents, Starting Gear, Spells)
    const itemsToCreate = [];

    if (this.data.selectedLineageId) {
      const l = this.data.lineages.find(item => item.id === this.data.selectedLineageId);
      if (l) itemsToCreate.push(l.toObject());
    }
    for (const feature of this.data.lineageStartingFeatures || []) {
      if (feature?.toObject) itemsToCreate.push(feature.toObject());
    }
    for (const featureId of (this.data.selectedUniqueFeatureIds || [])) {
      const feature = (this.data.allLineageDocs || []).find(item => (item.id || item._id) === featureId);
      if (feature?.toObject) itemsToCreate.push(feature.toObject());
    }

    const stampProfessionPath = (profObj, path) => {
      if (!profObj || !path) return;
      foundry.utils.setProperty(profObj, "flags.mythcraft-essence-sheet.professionTrack", path.id);
      foundry.utils.setProperty(profObj, "flags.mythcraft-essence-sheet.professionTrackName", path.name);
      const ranksHtml = path.ranks?.length
        ? `<ul>${path.ranks.map(r => `<li><strong>Rank ${r.rank}:</strong> ${r.text}</li>`).join("")}</ul>`
        : "";
      const pathSection = `<hr><h4>Chosen Path: ${path.name}</h4><p>${path.summary || ""}</p>${ranksHtml}`;
      const existingDesc = foundry.utils.getProperty(profObj, "system.description.value") || "";
      foundry.utils.setProperty(profObj, "system.description.value", `${existingDesc}${pathSection}`);
    };

    if (bg) itemsToCreate.push(bg.toObject());
    if (prof) {
      const profObj = prof.toObject();
      stampProfessionPath(profObj, selectedPath);
      itemsToCreate.push(profObj);
      const professionBaseName = prof.name.replace(/ profession$/i, "").trim().toLowerCase();
      const rankOne = (this.data.allBopsDocs || []).find(item => item.name.toLowerCase().startsWith(`${professionBaseName}: rank 1`));
      if (rankOne) itemsToCreate.push(rankOne.toObject());
    }

    // Knave second profession items
    if (prof2) {
      const profObj2 = prof2.toObject();
      stampProfessionPath(profObj2, selectedPath2);
      itemsToCreate.push(profObj2);
      const prof2BaseName = prof2.name.replace(/ profession$/i, "").trim().toLowerCase();
      const rankOne2 = (this.data.allBopsDocs || []).find(item => item.name.toLowerCase().startsWith(`${prof2BaseName}: rank 1`));
      if (rankOne2) itemsToCreate.push(rankOne2.toObject());
    }

    const addTalentAndGrants = (talentDoc) => {
      if (!talentDoc || typeof talentDoc.toObject !== "function") return;
      itemsToCreate.push(talentDoc.toObject());
      const parsed = talentDoc._cachedParsed || (talentDoc._cachedParsed = parseTalentData(talentDoc));
      for (const grant of parsed.grantedTalents || []) {
        if (grant.type === "grant_talent" && grant.talentName) {
          const gClean = String(grant.talentName).toLowerCase().trim();
          const grantedDoc = (this.data.talents || []).find(t => String(t.name || "").toLowerCase().trim() === gClean);
          if (grantedDoc && typeof grantedDoc.toObject === "function") {
            itemsToCreate.push(grantedDoc.toObject());
          }
        }
      }
    };

    if (startingTalent) addTalentAndGrants(startingTalent);

    for (const extraId of this.data.selectedExtraTalentIds) {
      const extra = this.data.talents.find(t => t.id === extraId);
      if (extra) addTalentAndGrants(extra);
    }

    for (const spellId of this.data.selectedSpellIds) {
      const sp = this.data.availableSpells.find(s => s.id === spellId);
      if (sp) itemsToCreate.push(sp.toObject());
    }

    // Helper to resolve an item directly from the compendiums by name or alias
    const resolveCompendiumItem = async (gear) => {
      const cleanName = (typeof gear === "string" ? gear : gear.name || "").trim();
      if (!cleanName) return null;

      const lower = cleanName.toLowerCase();
      const baseName = lower
        .replace(/\([^)]+\)/g, "")
        .replace(/\[[^\]]+\]/g, "")
        .replace(/^(a|an|the|one|two|three|four|five|\d+)\s+/i, "")
        .trim();

      const parenMatch = lower.match(/^([^\(]+)\s*\(([^)]+)\)$/);
      const invertedName = parenMatch ? `${parenMatch[2].trim()} ${parenMatch[1].trim()}` : "";
      const singularName = lower.endsWith("s") ? lower.slice(0, -1) : lower;

      const searchPools = [
        this.data.allEquipmentDocs || [],
      ];

      for (const pool of searchPools) {
        // 1. Exact match
        let match = pool.find(d => (d.name || "").trim().toLowerCase() === lower);
        if (match) return match;

        // 2. Base name / Inverted name / Singular match
        match = pool.find(d => {
          const dName = (d.name || "").trim().toLowerCase();
          const dBase = dName
            .replace(/\([^)]+\)/g, "")
            .replace(/\[[^\]]+\]/g, "")
            .replace(/^(a|an|the)\s+/i, "")
            .trim();
          return dName === baseName ||
                 (invertedName && dName === invertedName) ||
                 (dBase && (dBase === baseName || dBase === singularName)) ||
                 (baseName && dName.includes(baseName)) ||
                 (baseName && baseName.length >= 4 && dName.length >= 4 && baseName.includes(dName));
        });
        if (match) return match;
      }

      // If still not found, search equipment packs only (never spell/talent/lineage/BOP packs)
      const equipmentPacks = getAvailableCompendiums().equipment || [];
      for (const pack of equipmentPacks) {
        if (pack.documentName !== "Item") continue;
        if (pack.index) {
          const entry = pack.index.find(e => {
            const eName = (e.name || "").trim().toLowerCase();
            return eName === lower || eName === baseName || (invertedName && eName === invertedName) || (baseName && eName.includes(baseName));
          });
          if (entry) {
            const doc = await pack.getDocument(entry._id || entry.id);
            if (doc && !["spell", "talent", "lineage", "ancestry", "background", "profession"].includes(doc.type)) {
              return doc;
            }
          }
        }
      }

      return null;
    };

    // Starting gear helper: sources full compendium items whenever a matching name exists
    const addGearItems = async (gearList, sourceLabel = "background / profession") => {
      for (const gear of gearList || []) {
        const qty = Number(gear.quantity) || 1;
        const compItem = await resolveCompendiumItem(gear);

        if (compItem && typeof compItem.toObject === "function") {
          const obj = compItem.toObject();
          foundry.utils.setProperty(obj, "system.quantity", qty);
          obj.img = resolveItemIcon(obj, obj.img, obj.type);
          itemsToCreate.push(obj);
        } else {
          const lowerName = (gear.name || "").toLowerCase();
          let itemType = "gear";
          if (/(?:sword|blade|dagger|axe|bow|crossbow|halberd|spear|knife|quarterstaff|hammer|mace|flail|club|cestus|knuckles)/i.test(lowerName)) {
            itemType = "weapon";
          } else if (/(?:armor|mail|gambeson|brigandine|leather|plate|cuirass|robes?|shield)/i.test(lowerName)) {
            itemType = "armor";
          }
          itemsToCreate.push({
            name: gear.name,
            type: itemType,
            img: resolveItemIcon(gear.name, null, itemType),
            system: {
              quantity: qty,
              description: { value: `<p>Acquired from ${sourceLabel}.</p>` },
            },
          });
        }
      }
    };

    // Background starting gear & item grant advancements
    if (parsedBg?.startingGear?.length) {
      await addGearItems(parsedBg.startingGear, "background starting equipment");
    }

    const processItemGrantAdvancements = async (itemDoc) => {
      if (!itemDoc) return;
      const advs = Array.isArray(itemDoc.system?.advancements)
        ? itemDoc.system.advancements
        : typeof itemDoc.system?.advancements === "object"
          ? Object.values(itemDoc.system.advancements)
          : [];

      for (const adv of advs) {
        if (adv.type === "itemGrant" || adv.documentClass?.TYPE === "itemGrant") {
          for (const poolItem of adv.pool || []) {
            if (poolItem.uuid) {
              try {
                const fetched = await fromUuid(poolItem.uuid);
                if (fetched && typeof fetched.toObject === "function") {
                  const obj = fetched.toObject();
                  obj.img = resolveItemIcon(obj, obj.img, obj.type);
                  itemsToCreate.push(obj);
                }
              } catch (e) {}
            }
          }
        }
      }
    };

    if (selectedLineage) await processItemGrantAdvancements(selectedLineage);
    for (const feature of this.data.lineageStartingFeatures || []) {
      if (feature) await processItemGrantAdvancements(feature);
    }
    for (const featureId of (this.data.selectedUniqueFeatureIds || [])) {
      const feature = (this.data.allLineageDocs || []).find(item => (item.id || item._id) === featureId);
      if (feature) await processItemGrantAdvancements(feature);
    }
    if (bg) await processItemGrantAdvancements(bg);
    if (prof) await processItemGrantAdvancements(prof);
    if (prof2) await processItemGrantAdvancements(prof2);

    // Profession starting gear
    if (parsedProf?.startingGear) await addGearItems(parsedProf.startingGear, "profession starting equipment");
    if (parsedProf2?.startingGear) await addGearItems(parsedProf2.startingGear, "profession starting equipment");

    // Deduplicate by type:name — only stack quantities for equipment types
    const STACKABLE_TYPES = new Set(["gear", "equipment", "weapon", "armor", "consumable", "tool", "loot", "item", "container"]);
    const seenNames = new Map(); // type:name -> index in uniqueItemsToCreate
    const uniqueItemsToCreate = [];
    for (const itemData of itemsToCreate) {
      const nameKey = String(itemData.name || "").toLowerCase().trim();
      const typeKey = String(itemData.type || "item").toLowerCase().trim();
      const key = `${typeKey}:${nameKey}`;
      if (seenNames.has(key)) {
        if (STACKABLE_TYPES.has(typeKey)) {
          const existingIdx = seenNames.get(key);
          const existing = uniqueItemsToCreate[existingIdx];
          const existingQty = Number(existing?.system?.quantity) || 1;
          const newQty = Number(itemData?.system?.quantity) || 1;
          if (existing?.system?.quantity !== undefined) {
            existing.system.quantity = existingQty + newQty;
          }
        }
        continue;
      }
      seenNames.set(key, uniqueItemsToCreate.length);

      if (isDefaultIcon(itemData.img)) {
        itemData.img = resolveItemIcon(itemData, itemData.img, itemData.type);
      }

      // Initialize pseudo-document advancement flags so system's prepareDerivedData won't log undefined selection error
      if (itemData.system?.advancements) {
        const advs = Array.isArray(itemData.system.advancements)
          ? itemData.system.advancements
          : typeof itemData.system.advancements === "object"
            ? Object.values(itemData.system.advancements)
            : [];
        for (const adv of advs) {
          const advId = adv.id || adv._id;
          if (advId) {
            foundry.utils.setProperty(itemData, `flags.mythcraft.advancement.${advId}.selected`, {});
          }
        }
      }

      uniqueItemsToCreate.push(itemData);
    }

    let createdItems = [];
    if (uniqueItemsToCreate.length > 0) {
      createdItems = await this.actor.createEmbeddedDocuments("Item", uniqueItemsToCreate, {
        skipGrantPrompt: true,
      });
      await syncActorTalentActiveEffects(this.actor, { notify: false });
    }
    return createdItems;
  }

  /**
   * Prompts the user to start Character Creation for a Level 0 or unbuilt character.
   * @param {Actor} actor
   * @param {Application} [sheet]
   */
  static async promptStartup(actor, sheet) {
    if (!actor || actor.type !== "character") return;
    const curLevel = Number(actor.system?.level ?? 0);
    const hasLineage = actor.items.some(i => i.type === "lineage" || String(i.name || "").toLowerCase().endsWith(" lineage"));
    const isUnbuilt = curLevel === 0 || (!hasLineage && curLevel <= 1);
    if (!isUnbuilt) return;

    // Check if a wizard or startup dialog is already open for this actor
    const openWizard = Array.from(foundry.applications?.instances?.values?.() ?? [])
      .find(w => w instanceof CharacterCreationWizard && w.actor?.id === actor.id);
    if (openWizard) return;

    new Dialog({
      title: "Start Character Creation?",
      content: `
        <div class="insufficient-ap-modal-content" style="padding: 4px;">
          <div class="ap-modal-banner">
            <div class="ap-modal-icon"><i class="fas fa-sparkles"></i></div>
            <div class="ap-modal-text">
              <p class="ap-modal-actor"><strong>${actor.name}</strong> is currently a new <strong>${curLevel === 0 ? "Level 0" : "Unbuilt"}</strong> character.</p>
              <p style="margin: 4px 0 0; font-size: 12px; color: #94a3b8;">Would you like to step through the guided MythCraft Character Creation Wizard?</p>
            </div>
          </div>
        </div>
      `,
      buttons: {
        begin: {
          icon: '<i class="fas fa-wand-magic-sparkles"></i>',
          label: "Begin Wizard",
          callback: () => {
            new CharacterCreationWizard(actor).render(true);
          },
        },
        import: {
          icon: '<i class="fas fa-file-import"></i>',
          label: "Import JSON",
          callback: () => {
            actor.importFromJSONDialog?.();
          },
        },
        skip: {
          icon: '<i class="fas fa-forward"></i>',
          label: "Skip",
          callback: () => {},
        },
      },
      default: "begin",
    }, {
      classes: ["dialog", "essence-dialog"],
      width: 440,
    }).render(true);
  }
}

