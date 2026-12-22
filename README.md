# PF1 Conditionals

A Foundry VTT module for the Pathfinder 1e system. The system only allows conditional modifiers on single actions. This
module adds them to the Changes tab of items, and the roll dialog then offers them on every roll they apply to: attacks
and other actions, skills, saving throws and other d20 rolls. A ranger's Favored Enemy, for example, can offer its bonus
on every weapon attack and on Perception checks.

![The roll dialog of a longbow, with a checkbox for Favored Enemy](docs/images/attack-dialog.png)

The interface is available in English.

## Installation

You need Foundry VTT 14.370 or later, the Pathfinder 1e system 12.1 or later, and the libWrapper module.

1. Put the module's folder into the `Data/modules` directory of your Foundry user data, or link it there. The folder
   must be named `pf1e-conditionals`.
2. Restart Foundry if it was running.
3. Open your world as a GM. In the Settings sidebar, open Module Management and enable PF1 Conditionals and libWrapper.

Enabling the module also changes how conditionals already stored on actions are calculated. See
[Conditionals on actions](#conditionals-on-actions).

## Quick guide

This sets up a ranger's Favored Enemy with humans as the enemy. It gives +2 on weapon attack and damage rolls and on
several skills.

1. Open the Favored Enemy class feature on the ranger and go to its Changes tab.
2. Click the plus next to Conditional Modifiers. This adds a conditional and opens its editor.
3. Name it "Favored Enemy: Humans".
4. Click Add Modifier, enter 2 as the formula and select Attack as the target. Add a second modifier the same way with
   Damage as the target.
5. Add another modifier with 2 as the formula, select Skill Checks as the target and Perception next to it. Repeat this
   for Survival and the other skills.
6. Open Filters and add "Melee Weapon Attack", "Ranged Weapon Attack" and "Thrown Weapon Attack" to Action Types, so
   that spells are left out.

![The editor with modifiers for attack, damage, Perception and Survival, and three action types as filter](docs/images/editor.png)

Changes in the editor are saved immediately. The Changes tab lists the conditional with its modifiers:

![The Changes tab of Favored Enemy with the Conditional Modifiers section](docs/images/changes-tab.png)

The dialogs of weapon attacks and of the chosen skills now have a checkbox for it. Check it when the target is human.

![The roll dialog of a Perception check with the same checkbox](docs/images/skill-dialog.png)

Some feats, such as Point-Blank Shot and Power Attack, already have a checkbox of the system's own in the attack dialog.
Don't add a conditional for those, or the bonus counts twice.

### Options of a conditional

A conditional is switched on or off as a whole, with all its modifiers.

"On by default" decides whether the checkbox starts checked. Rolls that skip the dialog use it as well. The conditional
is hidden while its activation formula is zero, so `gt(@resources.panache.value, 0)` offers it only while there is
panache left.

"Applies To" can limit a conditional to the item itself. This covers the item's own actions and attacks created from it,
even if the item is not active. Filters limit which actions the conditional is offered on, such as by weapon group or
spell school. They have no influence on d20 rolls.

The note appears on the chat card if the conditional is used, either once or on each attack.

### Which items grant conditionals?

An item grants its conditionals while it is active, such as a buff that is switched on or equipment that is worn. With
[PF1 Environmental Effects](https://github.com/Pathfinder1e-FoundryVTT-Modules/pf1-environmental-effects) enabled, the
items it applies to an actor grant theirs too.

### Copying

Drag a conditional from one item sheet to another to copy it. This also works from and to the Conditional Modifiers tab
of actions, which leaves out what the other side does not support.

## Modifiers

Each modifier has a formula, a target and, for most targets, a bonus type. Bonuses of the same type don't stack, neither
with each other nor with ordinary changes, unless the type always stacks (such as dodge). Penalties always stack.

Formulas use the roll data of the roll. `@source` is the item granting the conditional, for example `@source.level` for
a buff's level.

### D20 rolls

The targets are skill checks, saving throws, ability checks, initiative, BAB checks, caster level checks and
concentration checks. Skills can be narrowed down to one skill or to all skills of an ability, saving throws to one
save, and caster level and concentration checks to one spellcasting class.

Caster level and concentration checks made from a spell's chat card use the caster level the spell was cast with,
including conditionals and the adjustment in the dialog. The difference appears in the formula as "Spell CL".

### Attacks and damage

Attack, damage, critical multiplier and critical threat range can target all attacks, a numbered attack, haste, Rapid
Shot or a named manual attack. Damage and critical multiplier can also target Manyshot. The numbers count only base,
iterative and formula attacks, so enabling haste doesn't shift them.

Damage of the same type as the attack's is added to it, and damage of another type is listed separately. Bonuses of the
same type don't stack within one damage type.

Critical Threat Range takes the number of results to add, so 1 turns 19-20 into 18-20. `@threat` is the number of
results the attack threatens with, so the formula `@threat` doubles the range. Give keen and Improved Critical the same
bonus type to keep them from stacking. Broken weapons and combat maneuvers are left alone.

Replace Base Damage replaces the action's first damage formula and keeps its damage type.

Damage Multiplier multiplies either everything a critical hit would multiply, or only the damage formulas of the action.
Two doublings make a tripling, and the result is rounded down. Damage added by a critical hit is not multiplied again.

### Other action values

Enhancement bonus, save DC, caster level and charge cost are added to the action's own value.

Base Attack Bonus and Size (Damage) can be added to or replaced. BAB also changes Power Attack and similar feats, but
not the number of attacks. Size changes damage only and goes from 0 (Fine) to 8 (Colossal), with Medium being 4.

### Extra attacks and ammunition

Extra Attacks adds as many attacks to a full attack as the formula says, up to 50. They are listed last, use default
ammunition, and carry the name of the conditional. To give them a bonus or penalty of their own, add a second modifier
to the same conditional that targets "Own Extra Attacks".

Ammunition Use changes how much ammunition each attack uses, so -1 usually means none. There still has to be ammunition
to attack with. Actions that don't use ammunition are left alone.

### Fortune and misfortune

Fortune and Misfortune roll the d20 twice and keep the higher or lower one. They can apply to everything, to all or
certain attacks, or to certain d20 rolls such as Will saves. An attack's critical confirmation is rolled the same way.
If both apply, they cancel out regardless of their number. Dice entered in the dialog, Take 10 and Take 20 win over
them.

## Conditionals on actions

Three things change for conditionals stored on actions, even if no item has any:

- Attack bonuses follow the stacking rules. The system adds them up regardless of their type, so characters with two
  bonuses of the same type will see a lower total. Disable "Apply stacking rules to conditionals on actions" in the
  module's settings to get the old total back.
- Damage of the attack's own type is added to it instead of being listed separately. The total stays the same.
- Damage on actor sheets includes them if they are on by default and apply to all damage. The system means to do this
  but leaves them out.

## Actor sheets

The attack bonus and damage on actor sheets include conditionals that are on by default and apply to all attacks. BAB is
included as well. The tooltips list conditionals in a group of their own, along with the item granting them.

## Known pitfalls

- Actor sheets leave out extra attacks, critical-only modifiers, modifiers for certain attacks, size, replaced base
  damage and damage multipliers.
- If several conditionals replace the same value, the last one is used and a warning appears.
- In the formulas of extra attacks, ammunition use, threat range, BAB and damage multipliers, dice count as their
  minimum.
- Conditionals limited to their own item are not offered on d20 rolls.
- The Changes tabs of skill and spellcasting items don't have the Conditional Modifiers section.

## Development

Clone the repository into the `Data/modules` directory of your Foundry user data, or link it there. The folder must be
named `pf1e-conditionals`. Foundry loads the source files directly, so changes only need a reload. Changes to
`module.json` need a restart of the world.

The code that hooks into the system's internals is in `scripts/adapter.mjs`. `tests/scenario.js` tests d20 rolls and
`tests/scenario-actions.js` tests attacks and other actions: log in to a disposable world as a GM and paste them into
the browser console.

`npm install` followed by `npm run build` creates the release package in `dist`, with scripts and styles bundled and
minified. To release a version, publish a GitHub release with a tag such as `v1.2.3`. A workflow then builds the package
with that version number and attaches `module.json` and `module.zip` to the release.

### API

`game.modules.get("pf1e-conditionals").api` has these members:

- `getConditionals(item)` returns the conditionals of an item.
- `createConditional(item, data)` adds one and returns its ID.
- `collect(actor, context, rollData)` returns those offered on a roll, such as
  `{ target: "skill", id: "climb", ability: "str" }`, or on an action with `{ action }`.
- `Conditional` is the data model.

The hook `pf1e-conditionals.collectSources` receives an actor and an array of items. Add items to the array to have them
grant conditionals to the actor.

## AI disclaimer

AI was used in this project to help with coding, release automation and documentation.

## License

[GNU Affero General Public License v3.0](LICENSE)
