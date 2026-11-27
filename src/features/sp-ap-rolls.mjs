/**
 * mythcraft-essence-sheet | src/features/sp-ap-rolls.mjs
 *
 * Universal action execution, attack rolling, spell casting, AP/SP enforcement,
 * tactical modifier calculation, and resource deduction.
 */

import { getSetting } from "../settings.mjs";
import { getActorCritHit, getActorCritFail, hasAstoundingCritical } from "./luck-points.mjs";
import { applyMessageRollMode } from "./roll-privacy.mjs";
import { getSpellLibraryEntry, evaluateSpellScalingAndUpcharge } from "../data/spell-library.mjs";
import { isBrassKnuckles, isUnarmedOrNaturalWeapon } from "./equipment-automation.mjs";
import {
  getActorActiveEffectBonuses,
  getWeaponFilteredApcReduction,
  getSpellFilteredCostModifiers,
} from "./active-effect-engine.mjs";
import { safeEvalMath } from "../utils/security.mjs";

/**
 * Evaluates an APC formula string (e.g. "8-STR, min 4", "5-DEX", "3")
 * @param {string} formula
 * @param {Actor} actor
 * @returns {number}
 */
export function evaluateApcFormula(formula, actor) {
  if (!formula || typeof formula !== "string") return 3;
  let cleanFormula = formula.trim();

  const minMatch = cleanFormula.match(/^(.*?)[,\s]+min\s+(\d+)$/i);
  if (minMatch) {
    cleanFormula = `Math.max(${minMatch[1]}, ${minMatch[2]})`;
  }
  const maxMatch = cleanFormula.match(/^(.*?)[,\s]+max\s+(\d+)$/i);
  if (maxMatch) {
    cleanFormula = `Math.min(${maxMatch[1]}, ${maxMatch[2]})`;
  }

  const attrs = ["str", "dex", "end", "con", "int", "awr", "per", "wis", "cha", "luck", "agi", "cor", "san"];
  for (const attr of attrs) {
    const val = Number(actor?.system?.attributes?.[attr]?.value ?? actor?.system?.attributes?.[attr] ?? 0);
    const reg = new RegExp(`@?${attr}\\b`, 'gi');
    cleanFormula = cleanFormula.replace(reg, val);
  }

  const res = safeEvalMath(cleanFormula, 3);
  if (Number.isFinite(res) && res >= 0) return res;
  return 3;
}

/**
 * Calculates effective APC for an item
 * @param {Item} item
 * @param {Actor} actor
 * @param {object} [options={}]
 * @returns {number}
 */
export function calculateItemAPC(item, actor, options = {}) {
  if (!item) return 0;

  if (item.type === "spell") {
    const libEntry = getSpellLibraryEntry(item);
    if (libEntry && typeof libEntry.apc === "number") {
      return evaluateSpellScalingAndUpcharge(actor, libEntry).effectiveApc;
    }
  }
  if (!item) return 0;

  let baseApc = 0;
  const rawApc = item._source?.system?.apc ?? item.system?._source?.apc;
  if (typeof rawApc === "number" && !isNaN(rawApc) && rawApc > 0) {
    baseApc = Number(rawApc);
  } else {
    const rawFormula = item.system?.apcFormula || item._source?.system?.apcFormula || item.system?.apc_formula || "";
    if (rawFormula && typeof rawFormula === "string" && rawFormula.trim()) {
      baseApc = evaluateApcFormula(rawFormula, actor);
    } else {
      const direct = item.system?.apc;
      if (typeof direct === "number" && !isNaN(direct) && direct >= 0) {
        baseApc = Number(direct);
      }
    }
  }

  const targetActor = actor || item.actor || item.parent;
  if (targetActor && baseApc > 0) {
    const aeBonuses = getActorActiveEffectBonuses(targetActor);
    if (item.type === "weapon") {
      const { reduction, minApc } = getWeaponFilteredApcReduction(item, aeBonuses);
      if (reduction !== 0) {
        baseApc = Math.max(Math.min(baseApc, minApc), baseApc - reduction);
      }
    } else if (item.type === "spell") {
      const { apcReduction } = getSpellFilteredCostModifiers(item, aeBonuses);
      if (apcReduction !== 0) {
        baseApc = Math.max(1, baseApc - apcReduction);
      }
    } else {
      const apcRed = aeBonuses.reduceApc || 0;
      if (apcRed !== 0) {
        baseApc = Math.max(1, baseApc - apcRed);
      }
    }
  }

  return baseApc;
}

/**
 * Calculates SP cost for a spell or feature
 * @param {Item} item
 * @returns {number}
 */
export function calculateItemSP(item, actor = null) {
  if (!item) return 0;
  const targetActor = actor || item.actor || item.parent;
  if (item.type === "spell") {
    const libEntry = getSpellLibraryEntry(item);
    if (libEntry && typeof libEntry.spc === "number") {
      return evaluateSpellScalingAndUpcharge(targetActor, libEntry).effectiveSpc;
    }
  }
  let baseSpc = Number(
    item.system?.spc ??
    item.system?.spCost ??
    item.system?.sp ??
    item.system?.cost ??
    0
  );
  if (targetActor && baseSpc > 0) {
    const aeBonuses = getActorActiveEffectBonuses(targetActor);
    if (item.type === "spell") {
      const { spcReduction, isFreeSpell } = getSpellFilteredCostModifiers(item, aeBonuses);
      if (isFreeSpell) return 0;
      if (spcReduction !== 0) {
        baseSpc = Math.max(0, baseSpc - spcReduction);
      }
    } else {
      const spcRed = aeBonuses.reduceSpc || 0;
      if (spcRed !== 0) {
        baseSpc = Math.max(0, baseSpc - spcRed);
      }
    }
  }
  return baseSpc;
}

/**
 * Checks and enforces AP sufficiency for an actor
 * @param {Actor} actor
 * @param {number} cost
 * @param {object} [options={}]
 * @returns {Promise<boolean>}
 */
export async function checkAndEnforceAp(actor, cost, options = {}) {
  if (!actor || cost <= 0) return true;
  if (actor.type === "npc") return true; // NPCs are exempt

  const behavior = getSetting("insufficientApBehavior", "confirm");
  if (behavior === "disabled") return true;

  const currentAp = Number(actor.system?.ap?.value ?? 0);
  const currentSap = Number(actor.system?.ap?.special ?? 0);
  const availableAp = currentAp + currentSap;

  if (availableAp >= cost) return true;

  const shortage = cost - availableAp;
  const msg = `${actor.name} has only ${availableAp} AP (needs ${cost}, short by ${shortage}).`;

  if (behavior === "block") {
    ui.notifications.error(`[Insufficient AP] ${msg} Action blocked.`);
    return false;
  }

  if (behavior === "warn") {
    ui.notifications.warn(`[AP Warning] ${msg}`);
    return true;
  }

  // Default: Confirm dialog
  const apModalContent = `<p><strong>${actor.name}</strong> only has <strong>${availableAp} AP</strong> available, but this action costs <strong>${cost} AP</strong> (short by ${shortage} AP).</p><p>Do you want to proceed anyway?</p>`;
  const DialogV2 = foundry.applications?.api?.DialogV2;
  if (DialogV2?.confirm) {
    const confirmed = await DialogV2.confirm({
      window: { title: "Insufficient Action Points" },
      content: apModalContent,
      yes: { label: "Proceed Anyway", icon: "fas fa-check" },
      no: { label: "Cancel Action", icon: "fas fa-times", default: true },
      rejectClose: false,
    });
    return Boolean(confirmed);
  }
  if (typeof globalThis.Dialog !== "undefined") {
    return new Promise((resolve) => {
      new globalThis.Dialog({
        title: "Insufficient Action Points",
        content: apModalContent,
        buttons: {
          proceed: {
            icon: '<i class="fas fa-check"></i>',
            label: "Proceed Anyway",
            callback: () => resolve(true),
          },
          cancel: {
            icon: '<i class="fas fa-times"></i>',
            label: "Cancel Action",
            callback: () => resolve(false),
          },
        },
        default: "cancel",
        close: () => resolve(false),
      }).render(true);
    });
  }
  return true;
}

/**
 * Checks and enforces SP sufficiency for an actor
 * @param {Actor} actor
 * @param {number} cost
 * @returns {Promise<boolean>}
 */
export async function checkAndEnforceSp(actor, cost) {
  if (!actor || cost <= 0) return true;
  if (actor.type === "npc") return true;

  const enforce = getSetting("enforceSP", true);
  if (!enforce) return true;

  const currentSp = Number(actor.system?.sp?.value ?? 0);
  if (currentSp >= cost) return true;

  const shortage = cost - currentSp;
  const spModalContent = `<p><strong>${actor.name}</strong> has <strong>${currentSp} SP</strong> available, but this spell costs <strong>${cost} SP</strong>.</p><p>Cast anyway?</p>`;

  const DialogV2 = foundry.applications?.api?.DialogV2;
  if (DialogV2?.confirm) {
    const confirmed = await DialogV2.confirm({
      window: { title: "Insufficient Spell Points" },
      content: spModalContent,
      yes: { label: "Cast Anyway", icon: "fas fa-check" },
      no: { label: "Cancel Spell", icon: "fas fa-times", default: true },
      rejectClose: false,
    });
    return Boolean(confirmed);
  }
  if (typeof globalThis.Dialog !== "undefined") {
    return new Promise((resolve) => {
      new globalThis.Dialog({
        title: "Insufficient Spell Points",
        content: spModalContent,
        buttons: {
          proceed: {
            icon: '<i class="fas fa-check"></i>',
            label: "Cast Anyway",
            callback: () => resolve(true),
          },
          cancel: {
            icon: '<i class="fas fa-times"></i>',
            label: "Cancel Spell",
            callback: () => resolve(false),
          },
        },
        default: "cancel",
        close: () => resolve(false),
      }).render(true);
    });
  }
  return true;
}

/**
 * Deducts AP from an actor
 * @param {Actor} actor
 * @param {number} cost
 * @returns {Promise<number>} Remaining AP
 */
export async function deductAp(actor, cost) {
  if (!actor || cost <= 0) return Number(actor?.system?.ap?.value ?? 0);

  const currentAp = Number(actor.system?.ap?.value ?? 0);
  const currentSap = Number(actor.system?.ap?.special ?? 0);

  let newAp = currentAp;
  let newSap = currentSap;

  // Use regular AP first, then SAP
  if (newAp >= cost) {
    newAp -= cost;
  } else {
    const remainder = cost - newAp;
    newAp = 0;
    newSap = Math.max(0, newSap - remainder);
  }

  const updates = { "system.ap.value": newAp };
  if (actor.system?.ap?.special !== undefined) updates["system.ap.special"] = newSap;

  await actor.update(updates);
  return newAp;
}

/**
 * Deducts SP from an actor
 * @param {Actor} actor
 * @param {number} cost
 * @returns {Promise<number>} Remaining SP
 */
export async function deductSp(actor, cost) {
  if (!actor || cost <= 0) return Number(actor?.system?.sp?.value ?? 0);

  const currentSp = Number(actor.system?.sp?.value ?? 0);
  const newSp = Math.max(0, currentSp - cost);
  await actor.update({ "system.sp.value": newSp });
  return newSp;
}

/**
 * Refunds SP to an actor
 * @param {Actor} actor
 * @param {number} amount
 */
export async function refundSP(actor, amount) {
  if (!actor || amount <= 0) return;
  const currentSp = Number(actor.system?.sp?.value ?? 0);
  const maxSp = Number(actor.system?.sp?.max ?? 0);
  const newSp = Math.min(maxSp, currentSp + amount);
  await actor.update({ "system.sp.value": newSp });
  ui.notifications.info(`Refunded ${amount} SP to ${actor.name} (now ${newSp}/${maxSp}).`);
}

/**
 * Executes a full unified action roll (weapon attack, spell, feature check)
 * @param {Actor} actor
 * @param {Item} item
 * @param {object} [options={}]
 */
export async function executeUnifiedAction(actor, item, options = {}) {
  if (!actor || !item) return;

  const isCombat = !!game.combat?.started;
  const apCost = calculateItemAPC(item, actor, options);
  const spCost = calculateItemSP(item);

  // 1. Check AP & SP
  const canAp = isCombat ? await checkAndEnforceAp(actor, apCost, options) : true;
  if (!canAp) return;

  const canSp = await checkAndEnforceSp(actor, spCost);
  if (!canSp) return;

  // 2. Determine Attack / Roll formula
  const attrKey = (item.system?.attr || item.system?.attribute || "").toLowerCase().trim();
  const rawAttr = attrKey ? actor.system?.attributes?.[attrKey] : undefined;
  const attrMod = typeof rawAttr === "object" && rawAttr !== null ? Number(rawAttr.value ?? 0) : Number(rawAttr ?? 0);
  const attackBonus = Number(item.system?.attackBonus ?? item.system?.toHit ?? item.system?.bonus ?? 0);

  const totalMod = attrMod + attackBonus;
  const formula = totalMod !== 0 ? `1d20 + ${totalMod}` : "1d20";

  const RollClass = globalThis.mythcraft?.rolls?.AttributeRoll || Roll;
  const roll = new RollClass(formula, actor.getRollData(), {
    attribute: attrKey,
    flavor: `${item.name} Attack Roll`,
  });

  await roll.evaluate();

  // 3. Deduct resources
  const attackMode = getSetting("attackAPMode", "auto");
  const spellMode = getSetting("spellSPMode", "auto");

  if (isCombat && apCost > 0 && attackMode !== "disabled") {
    await deductAp(actor, apCost);
  }

  if (spCost > 0 && spellMode !== "disabled") {
    await deductSp(actor, spCost);
  }

  // 4. Critical hit & fumble check
  const critThreshold = getActorCritHit(actor);
  const critFailThreshold = getActorCritFail(actor);
  const dieResult = roll.dice[0]?.results?.[0]?.result;
  const isCrit = typeof dieResult === "number" && dieResult >= critThreshold;
  const isFumble = typeof dieResult === "number" && dieResult <= critFailThreshold;

  const isAstounding = hasAstoundingCritical(actor);
  if (isFumble && isAstounding) {
    if (actor.system?.ap !== undefined) {
      await actor.update({ "system.ap.value": 0 });
    }
    if (game.combat?.started && game.combat?.combatant?.actorId === actor.id) {
      if (game.user.isGM || game.combat.combatant?.isOwner) {
        await game.combat.nextTurn();
      }
    }
    ui.notifications.warn(`${actor.name} suffered a Critical Failure! Turn ended immediately and remaining AP lost (Astounding Critical).`);
  }

  // 5. Build chat message
  const spellLibEntry = item.type === "spell" ? getSpellLibraryEntry(item) : null;
  const spellHasLibDamage = spellLibEntry
    ? evaluateSpellScalingAndUpcharge(actor, spellLibEntry).effectiveDamage?.length > 0
    : false;

  const cardData = {
    actor,
    item,
    roll,
    total: roll.total,
    isCrit,
    isFumble,
    isAstoundingFumble: isFumble && isAstounding,
    apCost,
    spCost,
    hasDamage: !!(spellHasLibDamage || isBrassKnuckles(item) || isUnarmedOrNaturalWeapon(item) || item.system?.damage?.formula || item.system?.damageFormula || (Array.isArray(item.system?.damage) && item.system.damage.length > 0)),
  };

  const template = "modules/mythcraft-essence-sheet/templates/essence/chat/attack-card.hbs";
  let content = "";
  try {
    content = await (foundry.applications?.handlebars?.renderTemplate ?? renderTemplate)(template, cardData);
  } catch (err) {
    content = `
      <div class="mythcraft-chat-card attack-card">
        <div class="card-header">
          <h3>${item.name}</h3>
        </div>
        <div class="card-body">
          <div class="roll-result ${isCrit ? 'crit' : ''}">
            <span class="roll-total">${roll.total}</span>
            ${isCrit ? '<span class="crit-badge">CRITICAL HIT!</span>' : ''}
          </div>
          ${cardData.hasDamage ? `<button type="button" class="roll-damage" data-action="rollEssenceDamage" data-item-id="${item.id}" data-actor-id="${actor.id}" data-is-crit="${isCrit}"><i class="fas fa-sword"></i> Roll Damage</button>` : ''}
        </div>
      </div>`;
  }

  const messageData = {
    speaker: ChatMessage.getSpeaker({ actor }),
    flavor: `${item.name}`,
    content,
    flags: {
      "mythcraft-essence-sheet": {
        itemId: item.id,
        actorId: actor.id,
        isCrit,
        apCost,
        spCost,
        apDeducted: isCombat && apCost > 0 && attackMode !== "disabled",
        spDeducted: spCost > 0 && spellMode !== "disabled",
      },
    },
  };

  const activeRollMode = applyMessageRollMode(messageData, options?.rollMode);
  await roll.toMessage(messageData, { rollMode: activeRollMode });
}


