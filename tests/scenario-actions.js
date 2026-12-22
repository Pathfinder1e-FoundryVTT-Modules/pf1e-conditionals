/**
 * Checks of attacks and other actions. Paste into the browser console of a throwaway world as GM, with this module
 * active. Creates an actor and removes it again. Chat messages are left behind.
 */
await (async () => {
  const MODULE = "pf1e-conditionals";
  const api = game.modules.get(MODULE).api;
  const results = [];
  const check = (name, ok, info) => results.push({ name, ok: !!ok, info: ok ? "" : JSON.stringify(info) });
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const stacking = game.settings.get(MODULE, "stackActionConditionals");

  const abilities = Object.fromEntries(
    Object.entries({ str: 18, dex: 14, con: 10, int: 16, wis: 10, cha: 16 }).map(([id, value]) => [id, { value }]),
  );
  const actor = await Actor.implementation.create({ name: "PF1C Test", type: "character", system: { abilities } });
  try {
    const own = (id, formula, modifier) => ({
      _id: id.repeat(16), name: `Own ${id}`, default: true,
      modifiers: { [id.repeat(8)]: { _id: id.repeat(8), formula, ...modifier } },
    });
    const keyed = (action) => ({ [foundry.utils.randomID()]: action });
    const slash = {
      name: "Slash",
      actionType: "mwak",
      ability: { attack: "str", damage: "str", critRange: 19, critMult: 2 },
      damage: { parts: [{ formula: "1d8", types: ["slashing"] }] },
      extraAttacks: { type: "standard" },
    };
    await actor.createEmbeddedDocuments("Item", [
      { type: "class", name: "Fighter", system: { level: 8, hd: 10, bab: "high", subType: "base" } },
      {
        type: "weapon", name: "Sword",
        system: { equipped: true, proficient: true, weaponGroups: ["bladesHeavy"], baseTypes: ["Longsword"], actions: keyed(slash) },
      },
      {
        type: "attack", name: "Linked",
        system: { subType: "weapon", proficient: true, actions: keyed({ ...slash, name: "Stab" }) },
      },
      {
        type: "attack", name: "Own",
        system: {
          subType: "weapon", proficient: true,
          actions: keyed({
            ...slash,
            conditionals: {
              [`a`.repeat(16)]: own("a", "2", { target: "attack", subTarget: "allAttack", type: "competence" }),
              [`b`.repeat(16)]: own("b", "3", { target: "attack", subTarget: "allAttack", type: "competence" }),
              [`c`.repeat(16)]: own("c", "1d4", { target: "damage", subTarget: "allDamage", damageType: ["slashing"] }),
              [`d`.repeat(16)]: own("d", "1d6", { target: "damage", subTarget: "allDamage", damageType: ["fire"] }),
            },
          }),
        },
      },
      { type: "spellcasting", name: "Casting", system: { identifier: "wizard", ability: "int" } },
      {
        type: "feat", name: "Breath",
        system: {
          uses: { per: "day", max: 10, value: 10, maxFormula: "10" },
          actions: keyed({
            name: "Breathe", actionType: "save", save: { type: "ref", dc: "15" }, uses: { autoDeductChargesCost: "1" },
            damage: { parts: [{ formula: "2d6", types: ["fire"] }] },
          }),
        },
      },
      {
        type: "spell", name: "Fireball",
        system: {
          level: 3, school: "evo", descriptors: ["fire"], profile: "wizard", atWill: true, preparation: { value: 5, max: 5 },
          actions: keyed({
            name: "Cast", actionType: "spellsave", save: { type: "ref" },
            damage: { parts: [{ formula: "(@cl)d6", types: ["fire"] }] },
          }),
        },
      },
      {
        type: "attack", name: "Bow",
        system: {
          subType: "weapon", proficient: true,
          actions: keyed({
            ...slash, name: "Shoot", actionType: "rwak",
            extraAttacks: { type: "advanced", manual: [{ name: "Third", formula: "0" }, { name: "Fourth", formula: "0" }] },
          }),
        },
      },
      {
        type: "feat", name: "Cure",
        system: { actions: keyed({ name: "Heal", actionType: "heal", damage: { parts: [{ formula: "1d8", types: [] }] } }) },
      },
      { type: "ammo", name: "Arrow", system: { subType: "arrow", quantity: 10 } },
      {
        type: "attack", name: "Longbow",
        system: {
          subType: "weapon", proficient: true,
          actions: keyed({ ...slash, name: "Loose", actionType: "rwak", ammo: { type: "arrow", cost: 1 } }),
        },
      },
      { type: "buff", name: "Buff", system: { level: 4, active: true } },
      { type: "feat", name: "Feat" },
    ]);
    const item = (name) => actor.items.getName(name);
    await item("Sword").update({
      "system.links.children": [{ uuid: foundry.utils.buildRelativeUuid(item("Linked"), actor) }],
    });

    const use = (name, options = {}) => item(name).actions.contents[0].use({ skipDialog: true, ...options });
    const attack = (result, index = 0) => result.shared.chatAttacks[index];
    const formulas = (result, index = 0) => attack(result, index).damage.rolls.map((r) => r.formula);
    const critFormulas = (result, index = 0) => attack(result, index).critDamage.rolls.map((r) => r.formula);
    const hit = (result, index = 0) => attack(result, index).attack.formula;

    let created = [];
    const add = async (source, name, modifiers, data) => {
      created.push([source, await api.createConditional(item(source), {
        name, default: true, ...data,
        modifiers: Object.fromEntries([modifiers].flat().map((m, i) => [`m${i}`, m])),
      })]);
    };
    const reset = async () => {
      for (const [source, id] of created) {
        await item(source).update({ flags: { [MODULE]: { conditionals: { [id]: _del } } } });
      }
      created = [];
    };

    // Without granted conditionals
    let r = await use("Sword");
    check("Two attacks", r.shared.chatAttacks.length === 2, r.shared.chatAttacks.length);
    const plain = hit(r);

    // Stacking
    await add("Buff", "Low", { target: "attack", formula: "2", type: "morale" });
    await add("Feat", "High", { target: "attack", formula: "@source.level + 5", type: "morale" });
    await add("Feat", "Dice", { target: "attack", formula: "1d6", type: "morale" });
    await add("Feat", "Penalty", { target: "attack", formula: "-1", type: "morale" });
    r = await use("Sword");
    check("Attack stacking", hit(r).includes("5[High]") && !hit(r).includes("[Low]"), hit(r));
    check("Attack dice", hit(r).includes("1d6[Dice]") && hit(r).includes("1[Penalty]"), hit(r));
    check("Nothing left in the system's list", r.shared.conditionals.length === 0, r.shared.conditionals);
    const card = await game.messages.contents.at(-1).renderHTML();
    check("Names on card", ["High", "Dice"].every((n) => card.textContent.includes(n)), card.textContent.slice(0, 500));
    await reset();
    check("Same as before after removal", hit(await use("Sword")) === plain, plain);

    // Damage
    await add("Buff", "Flat", { target: "damage", formula: "2", type: "morale" });
    await add("Buff", "FlatHigh", { target: "damage", formula: "4", type: "morale", damageType: ["slashing"] });
    await add("Buff", "Extra", { target: "damage", formula: "1d4" });
    await add("Buff", "FireA", { target: "damage", formula: "1d6", damageType: ["fire"] });
    await add("Buff", "FireB", { target: "damage", formula: "3", damageType: ["fire"], critical: "nonCrit" });
    await add("Buff", "OnCrit", { target: "damage", formula: "9", critical: "crit" });
    r = await use("Sword", { dice: "20" });
    let f = formulas(r);
    check("Damage is merged by type", f.length === 2, f);
    check("Damage stacking", f[0].includes("(4)[FlatHigh]") && !f[0].includes("[Flat]") && f[0].includes("1d4"), f);
    check("Other damage type", f[1]?.includes("1d6") && f[1].includes("FireB"), f);
    check("Critical only damage", !f[0].includes("OnCrit") && critFormulas(r)[0]?.includes("(9)[OnCrit]"), critFormulas(r));
    check("Non-critical damage", !critFormulas(r).join().includes("FireB"), critFormulas(r));
    await reset();

    // Attack selection
    await add("Buff", "Second", [
      { target: "attack", subTarget: "seq:1", formula: "7" },
      { target: "damage", subTarget: "seq:1", formula: "7" },
      { target: "critMult", subTarget: "seq:1", formula: "1" },
    ]);
    await add("Buff", "Haste", { target: "attack", subTarget: "haste", formula: "6" });
    r = await use("Sword", { haste: true, dice: "20" });
    const which = (label) => r.shared.chatAttacks.map((c) => c.attack.formula.includes(label));
    check("Second attack with haste", which("[Second]").join() === "false,false,true", which("[Second]"));
    check("Haste attack", which("[Haste]").join() === "false,true,false", which("[Haste]"));
    check("Damage of second attack", !formulas(r, 0)[0].includes("Second") && formulas(r, 2)[0].includes("(7)[Second]"));
    const crits = r.shared.chatAttacks.map((c) => c.critDamage.rolls.length);
    check("Critical multiplier of second attack", crits.join() === "1,1,2", crits);
    check("Critical multiplier restored", r.shared.rollData.critMultBonus === 0, r.shared.rollData.critMultBonus);
    r = await use("Sword", { attacks: [1] });
    check("Second attack alone", r.shared.chatAttacks.length === 1 && hit(r).includes("7[Second]"), hit(r));
    await reset();

    await add("Buff", "Confirm", { target: "attack", formula: "8", critical: "crit" });
    await add("Buff", "Always", { target: "attack", formula: "6" });
    r = await use("Sword", { dice: "20" });
    const confirm = attack(r).critConfirm.formula;
    check("Confirmation bonus", !hit(r).includes("Confirm]") && confirm.includes("8[Confirm]"), [hit(r), confirm]);
    check("Attack bonus applies once to confirmation", confirm.split("6[Always]").length === 2, confirm);
    await reset();

    // Enhancement
    await add("Buff", "Magic", { target: "enhancement", formula: "2" });
    r = await use("Sword");
    check("Enhancement", hit(r).includes("2[Enhancement") && formulas(r)[0].includes("(2)[Enhancement"), [hit(r), formulas(r)]);
    await reset();

    // Scope
    await add("Sword", "Self", { target: "attack", formula: "5" }, { scope: "self" });
    check("Only this item: own action", hit(await use("Sword")).includes("[Self]"));
    check("Only this item: linked attack", hit(await use("Linked")).includes("[Self]"));
    check("Only this item: other attack", !hit(await use("Own")).includes("[Self]"));
    await item("Sword").update({ "system.equipped": false });
    check("Only this item: not equipped", hit(await use("Linked")).includes("[Self]"));
    await add("Sword", "All", { target: "attack", formula: "5" });
    check("Not equipped grants nothing else", !hit(await use("Own")).includes("[All]"));
    await item("Sword").update({ "system.equipped": true });
    check("Equipped grants to all", hit(await use("Own")).includes("[All]"));
    await reset();

    // Filters
    const offered = (name) => api.collect(actor, { action: item(name).actions.contents[0] }).map((e) => e.name);
    const modifier = { target: "damage", formula: "1" };
    await add("Buff", "Group", modifier, { filters: { weaponGroups: ["bladesHeavy", "axes"] } });
    await add("Buff", "Base", modifier, { filters: { baseTypes: ["longSWORD"] } });
    await add("Buff", "Type", modifier, { filters: { actionTypes: ["save"] } });
    await add("Buff", "Item", modifier, { filters: { itemTypes: ["weapon"], actionTypes: ["mwak"] } });
    await add("Buff", "School", modifier, { filters: { schools: ["evo"] } });
    check("Filters: weapon", offered("Sword").sort().join() === "Base,Group,Item", offered("Sword"));
    check("Filters: save", offered("Breath").join() === "Type", offered("Breath"));
    await reset();

    // Save based actions
    await add("Buff", "Save", [
      { target: "dc", formula: "2", type: "profane" },
      { target: "damage", formula: "5" },
      { target: "charges", formula: "2" },
    ], { note: "Note [[@source.level]]" });
    r = await use("Breath");
    check("Save DC", r.shared.saveDC === 17, r.shared.saveDC);
    check("Damage without attack", formulas(r)[0].includes("(5)[Save]"), formulas(r));
    check("Charges", item("Breath").system.uses.value === 7, item("Breath").system.uses.value);
    const note = (await game.messages.contents.at(-1).renderHTML()).textContent.replace(/\s+/g, " ");
    check("Footnote", note.includes("Note 4"), note);
    await reset();

    await add("Buff", "Effect", { target: "attack", subTarget: "seq:1", formula: "1" }, {
      note: "Effective", notePosition: "effect",
    });
    r = await use("Sword");
    const effects = r.shared.chatAttacks.map((c) => c.effectNotes.some((n) => n.text.includes("Effective")));
    check("Effect note on matching attack", effects.join() === "false,true", effects);
    await reset();

    // Spells
    const cl = item("Fireball").actions.contents[0].getRollData().cl;
    const dc = (await use("Fireball")).shared.saveDC;
    await add("Buff", "Spell", [
      { target: "cl", formula: "5" },
      { target: "dc", formula: "1d1" },
      { target: "damage", formula: "@cl" },
    ], { filters: { schools: ["evo"], descriptors: ["fire"] } });
    r = await use("Fireball");
    check("Caster level", r.shared.rollData.cl === cl + 5, [cl, r.shared.rollData.cl]);
    check("Caster level in damage", formulas(r)[0].includes(`(${cl + 5})[Spell]`), formulas(r));
    check("Spell DC with dice", r.shared.saveDC === dc + 1, [dc, r.shared.saveDC]);
    await reset();

    // Manual and ranged extra attacks
    await add("Buff", "Manual", { target: "attack", subTarget: "manual:Fourth", formula: "3" });
    await add("Buff", "Rapid", { target: "attack", subTarget: "rapidShot", formula: "3" });
    await add("Buff", "Many", { target: "damage", subTarget: "manyshot", formula: "3" });
    r = await use("Bow", { rapidShot: true, manyshot: true });
    const labels = (name) =>
      r.shared.attacks.filter(({ chatAttack: c }) => c.attack?.formula.includes(name)).map((a) => a.label).join();
    check("Manual attack", labels("[Manual]") === "Fourth", labels("[Manual]"));
    check("Rapid shot", labels("[Rapid]") === _loc("PF1.ChangeFlags.rapidShot"), labels("[Rapid]"));
    const many = r.shared.attacks.filter((a) => a.chatAttack.damage.rolls[0].formula.includes("[Many]")).map((a) => a.type);
    check("Manyshot", many.join() === "manyshot", many);
    await reset();

    await add("Buff", "Healing", { target: "damage", formula: "4", type: "sacred" });
    check("Healing", formulas(await use("Cure")).join().includes("(4)[Healing]"));
    await reset();

    await add("Buff", "Big", { target: "size", formula: "1" });
    const size = item("Sword").actions.contents[0].getRollData().size;
    check("Size", (await use("Sword")).shared.rollData.size === size + 1);
    await reset();

    // Checks made from spell cards
    const check20 = async (kind, reference) => {
      const { roll } = await item("Casting").system[kind]({ skipDialog: true, chatMessage: false, reference });
      return roll.total - roll.natural;
    };
    const casting = [await check20("rollCasterLevel"), await check20("rollConcentration")];
    r = await use("Fireball");
    check("Card without difference", (await check20("rollCasterLevel", r.shared.message.uuid)) === casting[0]);
    await add("Buff", "Spell", { target: "cl", formula: "5" });
    r = await use("Fireball");
    const { uuid } = r.shared.message;
    await reset();
    check("CL check from card", (await check20("rollCasterLevel", uuid)) === casting[0] + 5, casting);
    check("Concentration check from card", (await check20("rollConcentration", uuid)) === casting[1] + 5, casting);
    check("CL check elsewhere", (await check20("rollCasterLevel")) === casting[0]);
    r = await use("Sword");
    check("Cards of other items", (await check20("rollCasterLevel", r.shared.message.uuid)) === casting[0]);

    // Breakdown on the actor sheet
    const swing = () => item("Sword").actions.contents[0];
    const sheetBonus = (name = "Sword") =>
      item(name).actions.contents[0].getAttacks({ resolve: true, conditionals: true, bonuses: true })[0].bonus;
    const rolledBonus = async (name = "Sword") => {
      const { attack: roll } = attack(await use(name));
      return roll.total - roll.natural;
    };
    const damageText = () => pf1.utils.formula.actionDamage(swing());
    const initial = [sheetBonus(), damageText()];
    check("Sheet without conditionals", initial[0] === (await rolledBonus()), initial);
    await item("Feat").update({
      "system.changes": {
        aaaaaaaa: { formula: "2", target: "attack", type: "morale" },
        bbbbbbbb: { formula: "2", target: "damage", type: "morale" },
      },
    });
    await add("Buff", "Rally", [
      { target: "attack", formula: "4", type: "morale" },
      { target: "attack", subTarget: "seq:1", formula: "9" },
      { target: "attack", formula: "9", critical: "crit" },
      { target: "damage", formula: "3", type: "morale" },
      { target: "damage", formula: "1d6", damageType: ["fire"] },
      { target: "damage", formula: "9", critical: "crit" },
      { target: "enhancement", formula: "1" },
    ]);
    await add("Buff", "Optional", { target: "attack", formula: "9" }, { default: false });
    const lines = item("Sword").attackSources.map((s) => `${s.name}:${s.value}`);
    check("Sheet bonus equals roll", sheetBonus() === initial[0] + 5 && sheetBonus() === (await rolledBonus()), lines);
    check("Superseded bonus is not listed", !lines.some((l) => l.startsWith("Feat")), lines);
    check("Enhancement names its source", lines.includes("Enhancement Bonus (Rally (Buff)):1"), lines);
    const damageLines = swing().allDamageSources.map((s) => `${s.flavor}:${s.value}`);
    const wanted = ["Enhancement Bonus (Rally (Buff)):1", "Rally (Buff):3", "Rally (Buff):1d6"];
    check("Damage breakdown", damageLines.sort().join() === wanted.sort().join(), damageLines);
    check("Damage on sheet", damageText() !== initial[1] && damageText().includes("1d6"), [initial[1], damageText()]);
    const context = {};
    await actor.sheet._getTooltipContext(`item.${item("Sword").id}.attacks`, context);
    const group = context.sources.at(-1);
    check(
      "Own group in tooltip",
      group.label === _loc("PF1.Conditionals.many") && group.sources.map((s) => s.name).join() === "Rally (Buff)",
      context.sources,
    );
    const damageContext = {};
    await actor.sheet._getTooltipContext(`item.${item("Sword").id}.damage`, damageContext);
    check("Own group in damage tooltip", damageContext.sources.at(-1).sources.length === 2, damageContext.sources);
    await reset();
    await item("Feat").update({ "system.changes": { aaaaaaaa: _del, bbbbbbbb: _del } });
    check("Sheet as before", sheetBonus() === initial[0] && damageText() === initial[1], [sheetBonus(), damageText()]);
    for (const stack of [true, false]) {
      await game.settings.set(MODULE, "stackActionConditionals", stack);
      check(`Sheet with own conditionals (stacking ${stack})`, sheetBonus("Own") === (await rolledBonus("Own")), [
        sheetBonus("Own"), item("Own").attackSources,
      ]);
    }
    await game.settings.set(MODULE, "stackActionConditionals", true);
    const ownDamage = item("Own").actions.contents[0].allDamageSources.map((s) => `${s.flavor}:${s.value}`);
    check("Own damage in breakdown", ownDamage.join() === "Own c:1d4,Own d:1d6", ownDamage);

    // Threat range
    const threat = (result, index = 0) => attack(result, index).attack.options.critical;
    await add("Buff", "Keen", { target: "critRange", formula: "@threat", type: "enh" });
    await add("Feat", "Improved", { target: "critRange", formula: "@threat", type: "enh" });
    await add("Feat", "Second", { target: "critRange", subTarget: "seq:1", formula: "1" });
    r = await use("Sword");
    check("Threat range of each attack", threat(r) === 17 && threat(r, 1) === 16, [threat(r), threat(r, 1)]);
    check("Threat range of the action", item("Sword").actions.contents[0].critRange === 19);
    r = await use("Sword", { dice: "17" });
    check("Threat in wider range", attack(r).hasCritConfirm && critFormulas(r).length > 0, attack(r).attack.formula);
    check("Threat range without attack roll", (await use("Fireball")).shared.message);
    await item("Sword").update({ "system.broken": true });
    r = await use("Sword");
    check("Threat range if broken", item("Sword").system.isBroken && threat(r) === 20, [item("Sword").system.isBroken, threat(r)]);
    await item("Sword").update({ "system.broken": false });
    await reset();

    // BAB, with Power Attack scaling from it
    const actorBab = () => [actor.system.attributes.bab.total, actor.getRollData().attributes.bab.total].join();
    const babOf = (result) => attack(result).attack.formula.match(/(\d+)\[Base Attack Bonus\]/)?.[1];
    const sheetBefore = [sheetBonus(), actorBab()].join();
    await add("Buff", "Skilled", { target: "bab", formula: "@attributes.bab.total + 4", subTarget: "set" });
    await add("Buff", "AtBab", { target: "damage", formula: "@bab" });
    r = await use("Sword", { powerAttack: true });
    check("BAB replaced", babOf(r) === "12" && hit(r).includes("- 4[Power Attack]"), hit(r));
    check("Power Attack damage from BAB", formulas(r)[0].includes("8[Power Attack]"), formulas(r));
    check("Formulas use the new BAB", formulas(r)[0].includes("12"), formulas(r));
    check("BAB of the actor", actorBab() === "8,8", actorBab());
    check("BAB on sheet", sheetBonus() === (await rolledBonus()), [sheetBonus(), await rolledBonus()]);
    await add("Feat", "More", { target: "bab", formula: "1" });
    r = await use("Sword");
    check("BAB replaced and raised", babOf(r) === "13", hit(r));
    await item("Sword").update({ [`system.actions.${swing().id}.bab`]: "3" });
    r = await use("Sword");
    check("BAB with override of the action", babOf(r) === "8", hit(r)); // 3 + 4 + 1
    await item("Sword").update({ [`system.actions.${swing().id}.bab`]: "" });
    await reset();
    actor.reset();
    check("BAB as before", [sheetBonus(), actorBab()].join() === sheetBefore, [sheetBonus(), actorBab(), sheetBefore]);

    await add("Buff", "Skilled", { target: "bab", formula: "12", subTarget: "set" });
    await actor.createEmbeddedDocuments("Item", [{
      type: "attack", name: "Trip",
      system: { subType: "weapon", proficient: true, actions: keyed({ ...slash, name: "Trip", actionType: "mcman" }) },
    }]);
    r = await use("Trip");
    check("BAB of maneuver", babOf(r) === "12", hit(r));
    await item("Fighter").update({ "system.level": 1, "system.bab": "low" });
    r = await use("Sword");
    check("BAB replacing zero", actorBab() === "0,0" && babOf(r) === "12", [actorBab(), hit(r)]);
    check("BAB replacing zero on sheet", sheetBonus() === (await rolledBonus()), sheetBonus());
    await item("Fighter").update({ "system.level": 8, "system.bab": "high" });
    await item("Trip").delete();
    await reset();

    // Size
    const sized = async (modifiers) => {
      await add("Buff", "Sized", [{ target: "damageBase", formula: "sizeRoll(1, 8, @size)" }, ...modifiers]);
      const result = await use("Sword");
      await reset();
      return { size: result.shared.rollData.size, formula: formulas(result)[0] };
    };
    const normal = await sized([]);
    const large = await sized([{ target: "size", subTarget: "set", formula: "5" }]);
    const huge = await sized([{ target: "size", formula: "1" }, { target: "size", subTarget: "set", formula: "5" }]);
    check("Size replaced", [normal, large, huge].map((s) => s.size).join() === "4,5,6", [normal, large, huge]);
    check("Dice of size", new Set([normal, large, huge].map((s) => s.formula)).size === 3, [normal, large, huge]);

    // Base damage and multipliers
    const total = (result) => attack(result).damage.rolls.map((roll) => roll.total).join();
    await add("Buff", "Ten", { target: "damageBase", formula: "@source.level + 6" });
    r = await use("Sword", { dice: "20" });
    check("Base damage replaced", total(r) === "14", [total(r), formulas(r)]);
    check("Base damage of the critical hit", attack(r).critDamage.rolls[0].total === 14, critFormulas(r));
    await add("Buff", "Morale", { target: "damage", formula: "3", type: "morale" });
    await add("Buff", "LessMorale", { target: "damage", formula: "2", type: "morale" });
    await add("Buff", "Splash", { target: "damage", formula: "5", critical: "nonCrit" });
    await add("Buff", "Burn", { target: "damage", formula: "3", damageType: ["fire"] });
    await add("Buff", "Flash", { target: "damage", formula: "1", damageType: ["fire"], critical: "nonCrit" });
    await add("Buff", "Double", { target: "damageMult", formula: "2" });
    r = await use("Sword", { dice: "20", powerAttack: true });
    // (10 + 4 + 3 + 6) * 2 + 5 and 3 * 2 + 1
    check("Everything doubled", total(r) === "51,7", [total(r), formulas(r)]);
    check("Second attack as well", attack(r, 1).damage.rolls.map((d) => d.total).join() === "51,7", formulas(r, 1));
    check("Critical damage not doubled", attack(r).critDamage.rolls.map((d) => d.total).join() === "23,3", critFormulas(r));
    await add("Feat", "Triple", { target: "damageMult", formula: "2" });
    check("Two doublings are a tripling", total(await use("Sword")) === "56,10");
    await add("Feat", "Half", { target: "damageMult", formula: "0.5" });
    check("Reduction", total(await use("Sword")) === "30,5"); // 17 * 1.5 + 5 and floor(3 * 1.5) + 1
    await reset();
    await add("Buff", "Ten", { target: "damageBase", formula: "10" });
    await add("Buff", "Dice", { target: "damageMult", subTarget: "dice", formula: "1.5" });
    check("Only formulas multiplied", total(await use("Sword")) === "19");
    await add("Buff", "All", { target: "damageMult", formula: "2" });
    r = await use("Sword");
    check("Both multipliers", total(r) === "33", [total(r), formulas(r)]); // 10 * 2.5 + 4 * 2
    await add("Buff", "Twelve", { target: "damageBase", formula: "12" });
    const warnings = [];
    const { warn } = ui.notifications;
    ui.notifications.warn = function (message, ...args) {
      warnings.push(message);
      return warn.call(this, message, ...args);
    };
    r = await use("Sword");
    delete ui.notifications.warn;
    check("Last replacement wins with a warning", total(r) === "38" && warnings.length === 1, [total(r), warnings]);
    await reset();
    await add("Buff", "Empower", [{ target: "damageMult", formula: "1.5" }, { target: "cl", formula: "5" }]);
    r = await use("Fireball");
    const [ball] = r.shared.chatAttacks[0].damage.rolls;
    check("Damage without attack", ball.formula.startsWith("floor(") && ball.total === Math.floor(ball.dice.reduce((sum, d) => sum + d.total, 0) * 1.5), ball.formula);
    r = await use("Cure");
    check("Healing", formulas(r)[0].startsWith("floor("), formulas(r));
    r = await use("Own", { dice: "20" });
    check("Damage of the action's conditionals", formulas(r)[0].includes("1d4") && formulas(r)[1].startsWith("floor("), formulas(r));
    const damageCard = await game.messages.contents.at(-1).renderHTML();
    check("Card of multiplied damage", damageCard.querySelectorAll(".inline-roll, .inline-result").length > 0, damageCard.outerHTML.slice(0, 300));
    await reset();

    // Extra attacks
    const names = (result) => result.shared.attacks.map((a) => a.label).join();
    await add("Buff", "Flurry", [
      { target: "extraAttack", formula: "2" },
      { target: "attack", subTarget: "granted", formula: "-3" },
      { target: "attack", subTarget: "seq:1", formula: "7" },
    ]);
    r = await use("Sword", { haste: true });
    check("Extra attacks are last", names(r).endsWith("Flurry #1,Flurry #2") && r.shared.attacks.length === 5, names(r));
    check("Penalty of extra attacks", which("[Flurry]").join() === "false,false,true,true,true", which("[Flurry]"));
    check("Numbering ignores them", hit(r, 2).includes("7[Flurry]") && !hit(r, 4).includes("7[Flurry]"), hit(r, 2));
    r = await use("Sword", { attacks: [3] });
    check("Extra attack alone", names(r) === "Flurry #2", names(r));
    r = await use("Sword", { fullAttack: false });
    check("No extra attacks on a single attack", r.shared.attacks.length === 1, names(r));
    await reset();

    // Fortune
    const { STANDARD_ROLL } = pf1.dice.D20RollPF;
    const dice = (roll) => roll.formula.split(" ")[0];
    await add("Buff", "Lucky", { target: "fortune", subTarget: "seq:1" });
    r = await use("Sword", { haste: true });
    const rolled = r.shared.chatAttacks.map((c) => dice(c.attack));
    check("Fortune on one attack", rolled.join() === [STANDARD_ROLL, STANDARD_ROLL, "2d20kh"].join(), rolled);
    check("Dice restored", !r.shared.config.dice, r.shared.config.dice);
    r = await use("Sword", { dice: "3d20kh" });
    check("Chosen dice win", dice(attack(r, 1).attack) === "3d20kh", hit(r, 1));
    await reset();
    await add("Buff", "Hexed", { target: "misfortune", subTarget: "all", formula: "5" });
    r = await use("Sword");
    check("Misfortune", dice(attack(r).attack) === "2d20kl" && !hit(r).includes("5[Hexed]"), hit(r));
    const save = (id, options = {}) => actor.system.rollSave(id, { skipDialog: true, chatMessage: false, ...options });
    let s = (await save("will")).roll;
    check("Misfortune on a save", dice(s) === "2d20kl" && !s.formula.includes("Hexed"), s.formula);
    check("Lower die is kept", s.natural === Math.min(...s.d20.results.map((d) => d.result)), s.d20.results);
    await add("Buff", "Blessed", { target: "fortune", subTarget: "roll:save:will" });
    check("They cancel out", dice((await save("will")).roll) === STANDARD_ROLL);
    check("Other saves are unaffected", dice((await save("ref")).roll) === "2d20kl");
    await reset();
    await add("Buff", "Agile", { target: "fortune", subTarget: "roll:skill:ability:dex" });
    const skill = async (id) => dice((await actor.rollSkill(id, { skipDialog: true, chatMessage: false })).roll);
    check("Fortune on dexterity skills", (await skill("acr")) === "2d20kh" && (await skill("clm")) === STANDARD_ROLL);
    check("Not on attacks", dice(attack(await use("Sword")).attack) === STANDARD_ROLL);
    check("Not offered on attacks", !api.collect(actor, { action: item("Sword").actions.contents[0] }).length);
    await reset();
    await add("Buff", "Always", { target: "fortune", subTarget: "all" });
    const quiet = { skipDialog: true, chatMessage: false };
    const others = [
      await actor.system.rollAbility("str", quiet),
      await actor.system.rollBAB(quiet),
      await item("Casting").system.rollConcentration(quiet),
      await item("Casting").system.rollCasterLevel(quiet),
    ];
    check("Fortune on other rolls", others.every(({ roll }) => dice(roll) === "2d20kh"), others.map((o) => o.roll.formula));
    check("Caller's dice win", dice((await save("ref", { dice: "1d10" })).roll) === "1d10");
    check("Take 10 wins", (await save("ref", { staticRoll: 10 })).roll.natural === 10);
    await reset();

    // Ammunition
    const arrows = () => item("Arrow").system.quantity;
    await item("Longbow").update({ "system.ammo.default": item("Arrow").id });
    await use("Longbow");
    check("Ammunition without conditionals", arrows() === 8, arrows());
    await add("Buff", "Double", { target: "ammo", formula: "1" });
    r = await use("Longbow");
    check("More ammunition", arrows() === 4 && attack(r).ammo.quantity === 2, [arrows(), attack(r).ammo]);
    check("Ammunition stored on card", r.shared.message?.system.rolls.attacks[0].ammo?.quantity === 2);
    check("Action is unchanged", item("Longbow").actions.contents[0].ammo.cost === 1);
    await item("Arrow").update({ "system.quantity": 3 });
    r = await use("Longbow");
    check("Too little ammunition for all", r.shared.attacks.length === 1 && arrows() === 1, [names(r), arrows()]);
    await reset();
    await add("Buff", "Conserve", { target: "ammo", formula: "-3" });
    r = await use("Longbow");
    check("No ammunition used", arrows() === 1 && r.shared.attacks.length === 2, [names(r), arrows()]);
    await add("Buff", "Extra", { target: "extraAttack", formula: "1" });
    r = await use("Longbow");
    check("Extra attack has ammunition", r.shared.attacks.length === 3, names(r));
    await item("Arrow").update({ "system.quantity": 0 });
    check("Ammunition must be present", !!(await use("Longbow"))?.error);
    await reset();
    await item("Arrow").update({ "system.quantity": 3 });

    // Toggling in the dialog
    await add("Buff", "Volley", { target: "extraAttack", formula: "1" });
    await add("Buff", "Double", { target: "ammo", formula: "1" }, { default: false });
    await add("Buff", "Late", { target: "extraAttack", formula: "1" }, { default: false });
    const findDialog = () =>
      [...foundry.applications.instances.values()].find((a) => a instanceof pf1.applications.ActionDialog);
    const pending = item("Longbow").actions.contents[0].use({ skipDialog: false });
    for (let i = 0; i < 50 && !findDialog()?.rendered; i++) await wait(100);
    const bow = findDialog();
    const state = () => bow.attacks.map((a) => `${a.label}:${a.hasAmmo ? 1 : 0}`).join();
    const toggle = async (index) => {
      bow.element.querySelectorAll("input.conditional")[index].click();
      await wait(400);
    };
    check("Dialog: extra attack listed", state().endsWith("Volley:1") && bow.attacks.length === 3, state());
    await toggle(2);
    check("Dialog: second one without ammunition", state().endsWith("Volley:1,Late:0"), state());
    bow.element.querySelector(".attack[data-index='3'] input.attack-selection").click();
    await wait(400);
    await toggle(0);
    check("Dialog: ammunition is passed on", state().endsWith("Late:1") && bow.attacks.length === 3, state());
    check("Dialog: selection is kept", bow.shared.config.attacks.join() === "2", bow.shared.config.attacks);
    await toggle(1);
    check("Dialog: higher cost", bow.attacks.filter((a) => a.hasAmmo).length === 1, state());
    await toggle(1);
    check("Dialog: cost back to normal", bow.attacks.filter((a) => a.hasAmmo).length === 3, state());
    bow.element.querySelector("[data-action='selectedAttacks']").click();
    r = await pending;
    check("Dialog: selected extra attack", names(r) === "Late" && arrows() === 2, [names(r), arrows()]);
    await reset();

    // Drag & drop
    const convert = await import("/modules/pf1e-conditionals/scripts/convert.mjs");
    await add("Buff", "Drag", [
      { target: "attack", subTarget: "seq:1", formula: "1", type: "morale" },
      { target: "damage", subTarget: "haste", formula: "2", damageType: ["fire"], critical: "nonCrit" },
      { target: "attack", subTarget: "manual:Fourth", formula: "3" },
      { target: "skill", formula: "4" },
    ]);
    const system = convert.toSystem(api.getConditionals(item("Buff"))[0].toObject());
    const back = convert.fromSystem(system);
    const targets = (data) => Object.values(data.modifiers).map((m) => `${m.target}.${m.subTarget}`).join();
    check("Drag to action", targets(system) === "attack.attack_1,damage.hasteDamage", system);
    check("Drag from action", targets(back.data) === "attack.seq:1,damage.haste" && !back.skipped, back);
    await reset();

    // Environmental effects
    const environment = game.modules.get("pf1-environmental-effects");
    if (environment?.active) {
      const fog = await Item.implementation.create({ type: "buff", name: "Fog", system: { level: 7 } });
      await api.createConditional(fog, {
        name: "Fog", default: true, modifiers: { a: { target: "attack", formula: "-@source.level", type: "circumstance" } },
      });
      const previous = game.settings.get(environment.id, "effects");
      await game.settings.set(environment.id, "effects", [...previous, { uuid: fog.uuid, enabled: true }]);
      await wait(500); // Actors are refreshed with a delay
      r = await use("Sword");
      check("Environmental effect", hit(r).includes("7[Fog]"), hit(r));
      await game.settings.set(environment.id, "effects", previous);
      await fog.delete();
    }

    // The action's own conditionals
    await game.settings.set(MODULE, "stackActionConditionals", true);
    r = await use("Own");
    check("Own bonuses do not stack", hit(r).includes("3[Own b]") && !hit(r).includes("Own a"), hit(r));
    check("Own damage is merged", formulas(r).length === 2 && formulas(r)[0].includes("1d4"), formulas(r));
    check("Own conditionals stay listed", r.shared.conditionals.length === 4);
    await add("Buff", "Granted", { target: "attack", formula: "4", type: "competence" });
    r = await use("Own");
    check("Own and granted do not stack", hit(r).includes("4[Granted]") && !hit(r).includes("Own"), hit(r));

    // Dialog
    const openDialog = async () => {
      const promise = item("Own").actions.contents[0].use({ skipDialog: false });
      const find = () => [...foundry.applications.instances.values()].find((a) => a instanceof pf1.applications.ActionDialog);
      for (let i = 0; i < 50 && !find()?.rendered; i++) await wait(100);
      const dialog = find();
      return { promise, dialog };
    };
    const natural = (result) => attack(result).attack.total - attack(result).attack.d20.total;
    for (const stack of [true, false]) {
      await game.settings.set(MODULE, "stackActionConditionals", stack);
      const { promise, dialog } = await openDialog();
      const boxes = [...dialog.element.querySelectorAll("input.conditional")];
      check(`Dialog lists all (stacking ${stack})`, boxes.length === 5, boxes.map((b) => b.name));
      const preview = dialog.attacks[0].bonus;
      dialog.element.querySelector("[data-action='fullAttack']").click();
      r = await promise;
      check(`Dialog preview equals roll (stacking ${stack})`, natural(r) === preview, [natural(r), preview, hit(r)]);
      check(`Dialog total (stacking ${stack})`, preview === (stack ? 16 : 21), preview);
    }

    await game.settings.set(MODULE, "stackActionConditionals", true);
    {
      await add("Feat", "Trained", { target: "bab", formula: "4" }, { default: false });
      await item("Feat").update({ "system.changeFlags": ["powerAttack"] });
      const { promise, dialog } = await openDialog();
      const powerAttack = dialog.element.querySelector("input[name='config.powerAttack']");
      if (!powerAttack?.checked) powerAttack?.click();
      await wait(300);
      const before = dialog.attacks[0].bonus;
      const click = async () => {
        // The order of the conditionals is not fixed
        [...dialog.element.querySelectorAll("input.conditional")]
          .find((input) => input.closest("label, .form-group").textContent.includes("Trained")).click();
        await wait(300);
        return dialog.attacks[0].bonus;
      };
      const bonuses = [await click(), await click(), await click()];
      dialog.element.querySelector("[data-action='fullAttack']").click();
      r = await promise;
      const expected = before + (powerAttack ? 3 : 4);
      check("BAB in dialog", bonuses.join() === [expected, before, expected].join(), [before, bonuses]);
      check("BAB in dialog equals roll", natural(r) === expected, [natural(r), expected, hit(r)]);
      check("Power Attack in dialog", !!powerAttack);
      await item("Feat").update({ "system.changeFlags": [] });
      const [source, id] = created.pop();
      await item(source).update({ flags: { [MODULE]: { conditionals: { [id]: _del } } } });
    }
    const { promise, dialog } = await openDialog();
    const box = [...dialog.element.querySelectorAll("input.conditional")].find((b) => b.name.includes("-"));
    box.click();
    await wait(500);
    const preview = dialog.attacks[0].bonus;
    dialog.element.querySelector("[data-action='fullAttack']").click();
    r = await promise;
    check("Unticked in dialog", preview === 15 && natural(r) === 15 && !hit(r).includes("Granted"), [preview, hit(r)]);
    await reset();
  }
  catch (err) {
    check("No errors", false, err.stack);
  }
  finally {
    await game.settings.set(MODULE, "stackActionConditionals", stacking);
    await actor.delete();
  }
  console.table(results);
  return results.filter((r) => !r.ok).length ? results.filter((r) => !r.ok) : `${results.length} checks passed`;
})();
