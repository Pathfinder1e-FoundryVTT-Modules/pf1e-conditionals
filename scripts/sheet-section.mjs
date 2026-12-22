import { MODULE_ID } from "./constants.mjs";
import { fromSystem, toSystem } from "./convert.mjs";
import { ConditionalEditor } from "./editor.mjs";
import { createConditional, deleteConditional, getConditionals, updateConditional } from "./model.mjs";
import { describe } from "./targets.mjs";

/**
 * Conditionals section of the changes tab.
 *
 * @param {ItemSheetPF} sheet
 * @returns {Promise<HTMLElement>}
 */
export async function createSection(sheet) {
  const item = sheet.item;
  const editable = sheet.isEditable;

  const html = await foundry.applications.handlebars.renderTemplate(`modules/${MODULE_ID}/templates/section.hbs`, {
    editable,
    conditionals: getConditionals(item).map((conditional) => ({
      id: conditional.id,
      name: conditional.name,
      self: conditional.scope === "self",
      default: conditional.default,
      details: Object.values(conditional.modifiers).map((m) => describe(m, item)),
    })),
  });
  const template = document.createElement("template");
  template.innerHTML = html.trim();
  const section = template.content.firstElementChild;

  const getId = (event) => event.target.closest("[data-conditional-id]")?.dataset.conditionalId;

  section.addEventListener("dragstart", (event) => {
    const conditional = getConditionals(item).find((c) => c.id === getId(event));
    if (!conditional) return;
    event.stopPropagation();
    const data = conditional.toObject();
    event.dataTransfer.setData("text/plain", JSON.stringify({
      // Allows dropping it on an action
      type: pf1.const.dragTypes.conditional,
      data: toSystem(data),
      [MODULE_ID]: { uuid: item.uuid, data },
    }));
  });

  if (!editable) return section;

  section.addEventListener("click", (event) => {
    const id = getId(event);
    switch (event.target.closest("[data-pf1c]")?.dataset.pf1c) {
      case "create":
        return createConditional(item).then((newId) => ConditionalEditor.open(item, newId));
      case "edit":
        return ConditionalEditor.open(item, id);
      case "delete":
        return confirmDelete(item, id);
    }
  });

  // Not part of the sheet's own form
  section.addEventListener("change", (event) => {
    event.stopPropagation();
    updateConditional(item, getId(event), { default: event.target.checked });
  });

  section.addEventListener("drop", (event) => {
    const dropped = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
    if (dropped.type !== pf1.const.dragTypes.conditional) return;
    event.preventDefault();
    event.stopPropagation();

    const own = dropped[MODULE_ID];
    if (own) {
      if (own.uuid !== item.uuid) createConditional(item, own.data);
      return;
    }
    const { data, skipped } = fromSystem(dropped.data);
    if (skipped) ui.notifications.warn("PF1C.Skipped", { format: { count: skipped } });
    createConditional(item, data);
  });

  return section;
}

async function confirmDelete(item, id) {
  const conditional = getConditionals(item).find((c) => c.id === id);
  if (!conditional) return;
  const confirmed = await foundry.applications.api.DialogV2.confirm({
    window: { title: "PF1C.Delete", icon: "fa-solid fa-trash" },
    content: `<p>${_loc("PF1C.DeleteConfirm", { name: foundry.utils.escapeHTML(conditional.name) })}</p>`,
  });
  if (confirmed) await deleteConditional(item, id);
}
