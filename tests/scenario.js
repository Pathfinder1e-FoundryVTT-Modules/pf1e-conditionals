/**
 * Checks of the d20 rolls. Paste into the browser console of a throwaway world as GM, with this module active.
 * Creates an actor and removes it again. Chat messages are left behind.
 */
await (async () => {
  const api = game.modules.get("pf1e-conditionals").api;
  const environment = game.modules.get("pf1-environmental-effects");
  const results = [];
  const check = (name, ok, info) => results.push({ name, ok: !!ok, info: ok ? "" : JSON.stringify(info) });
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  const abilities = Object.fromEntries(
    Object.entries({ str: 18, dex: 14, con: 10, int: 10, wis: 10, cha: 16 }).map(([id, value]) => [id, { value }]),
  );
  const actor = await Actor.implementation.create({ name: "PF1C Test", type: "character", system: { abilities } });
  const cleanup = [actor];
  try {
    await actor.createEmbeddedDocuments("Item", [
      { type: "spellcasting", name: "Casting", system: { identifier: "sorc", ability: "cha" } },
      { type: "buff", name: "Buff", system: { level: 4, active: true } },
      { type: "feat", name: "Feat" },
    ]);
    // The items are not necessarily returned in the given order
    const [profile, buff, feat] = ["Casting", "Buff", "Feat"].map((name) => actor.items.getName(name));

    const targets = ["skill", "save", "abilityCheck", "init", "babCheck", "clCheck", "concentration"];
    const everything = Object.fromEntries(
      targets.map((target, i) => [`m${i}`, { target, formula: "@source.level * 10", type: "morale" }]),
    );
    await api.createConditional(buff, { name: "Everything", default: true, modifiers: everything, note: "[[1+1]]" });

    const options = () => ({ skipDialog: true });
    const formula = () => game.messages.contents.at(-1).rolls[0].formula;
    const combat = await Combat.implementation.create({});
    cleanup.push(combat);
    await combat.activate();

    const rolls = {
      skill: (o) => actor.rollSkill("climb", o),
      save: (o) => actor.system.rollSave("will", o),
      abilityCheck: (o) => actor.system.rollAbility("str", o),
      init: (o) => actor.rollInitiative({ ...o, createCombatants: true, rerollInitiative: true }),
      babCheck: (o) => actor.system.rollBAB(o),
      clCheck: (o) => profile.system.rollCasterLevel(o),
      concentration: (o) => profile.system.rollConcentration(o),
    };
    for (const [target, roll] of Object.entries(rolls)) {
      await roll(options());
      check(`${target}: applied without dialog`, formula().includes("40"), formula());
    }

    const add = (name, modifier, data) =>
      api.createConditional(feat, { name, default: true, ...data, modifiers: { a: modifier } });
    const save = { target: "save", subTarget: "will" };
    await add("Lower", { ...save, formula: "2", type: "competence" });
    await add("Higher", { ...save, formula: "5", type: "competence" });
    await add("Penalty", { ...save, formula: "-3", type: "competence" });
    await add("Broken", { ...save, formula: "(3 +" });
    await add("Dice", { ...save, formula: "1d6" });
    await add("Off", { ...save, formula: "77" }, { default: false });
    await add("Available", { ...save, formula: "66" }, { condition: "gt(@abilities.str.mod, 3)" });
    await add("Unavailable", { ...save, formula: "88" }, { condition: "gt(@abilities.str.mod, 10)" });
    await add("Reflex", { target: "save", subTarget: "ref", formula: "99" });

    await rolls.save(options());
    const will = formula();
    check("Same bonus type does not stack", will.includes("5[Higher]") && !will.includes("[Lower]"), will);
    check("Penalties stack", will.includes("3[Penalty]"), will);
    check("Broken formula does not affect others", will.includes("1d6[Dice]"), will);
    check("Off by default", !will.includes("77"), will);
    check("Activation formula", will.includes("66[Available]") && !will.includes("88"), will);
    check("Sub-target", !will.includes("99"), will);
    check("Note", game.messages.contents.at(-1).system.notes.generic?.some((n) => n.text.includes("inline-roll")));

    const pending = actor.system.rollSave("will", { skipDialog: false });
    await wait(1000);
    const dialog = [...foundry.applications.instances.values()].find((app) => app.element.querySelector(".pf1c-choices"));
    const labels = [...dialog.element.querySelectorAll(".pf1c-choices label")];
    check("Dialog lists available conditionals", labels.length === 8, labels.map((l) => l.innerText));
    for (const label of labels) if (/Off|Dice/.test(label.innerText)) label.querySelector("input").click();
    dialog.element.querySelector("button[data-action='normal'], footer button").click();
    await pending;
    check("Dialog choices are used", formula().includes("77[Off]") && !formula().includes("Dice"), formula());

    const has = (id, ability) => api.collect(actor, { target: "skill", id, ability }).some((e) => e.name === "Skill");
    await add("Skill", { target: "skill", subTarget: "craft", formula: "1" });
    check("Skill covers subskills", has("craft.alchemy", "int") && !has("climb", "str"));
    await add("Skill", { target: "skill", subTarget: "ability:str", formula: "1" });
    check("Skills by ability", has("climb", "str") && !has("perception", "wis"));

    await buff.update({ "system.active": false });
    check("Inactive items grant nothing", !api.collect(actor, { target: "init" }).length);

    if (environment?.active) {
      const fog = await Item.implementation.create({ type: "buff", name: "Fog", system: { level: 7 } });
      cleanup.push(fog);
      await api.createConditional(fog, { name: "Fog", modifiers: { a: { target: "init", formula: "@source.level" } } });
      const previous = game.settings.get(environment.id, "effects");
      await game.settings.set(environment.id, "effects", [...previous, { uuid: fog.uuid, enabled: true }]);
      await wait(500); // Actors are refreshed with a delay
      check("Environmental effect", api.collect(actor, { target: "init" }).some((e) => e.rollData.source.level === 7));
      await game.settings.set(environment.id, "effects", previous);
      await wait(500);
      check("Environmental effect removed", !api.collect(actor, { target: "init" }).length);
    }
  }
  catch (err) {
    check("No errors", false, err.stack);
  }
  finally {
    for (const document of cleanup.reverse()) await document.delete();
  }
  console.table(results);
  return results.filter((r) => !r.ok).length ? results.filter((r) => !r.ok) : `${results.length} checks passed`;
})();
