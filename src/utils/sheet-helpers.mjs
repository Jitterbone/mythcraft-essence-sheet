/**
 * mythcraft-essence-sheet | src/utils/sheet-helpers.mjs
 *
 * Shared UI/sheet helper utilities for MythCraft Essence sheets.
 */

/**
 * Opens a Foundry FilePicker (v13+/v14 ApplicationV2 with v12 fallback) to select an image
 * and updates the target document field on selection.
 *
 * @param {Document} doc - The Foundry Document (Actor, Item, etc.) to update.
 * @param {string} [currentImg] - Current image path to initialize the picker at.
 * @param {object} [options={}] - Optional configuration.
 * @param {string} [options.field="img"] - Document field path to update with the selected image.
 * @param {number} [options.top] - Optional top position for the FilePicker window.
 * @param {number} [options.left] - Optional left position for the FilePicker window.
 * @returns {Promise<any>|undefined} Result of `fp.browse()` if doc is provided.
 */
export function openImageFilePicker(doc, currentImg, { field = "img", top, left } = {}) {
  if (!doc) return;
  const FilePickerClass = foundry.applications?.apps?.FilePicker?.implementation ?? FilePicker;
  const config = {
    type: "image",
    current: currentImg || doc?.img || "",
    callback: (path) => {
      doc.update({ [field]: path });
    },
  };
  if (typeof top === "number" && !Number.isNaN(top)) config.top = top;
  if (typeof left === "number" && !Number.isNaN(left)) config.left = left;
  const fp = new FilePickerClass(config);
  return fp.browse();
}
