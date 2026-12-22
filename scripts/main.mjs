import * as action from "./action.mjs";
import * as adapter from "./adapter.mjs";
import { collect } from "./collect.mjs";
import { MODULE_ID, STACK_ACTIONS_KEY } from "./constants.mjs";
import * as d20 from "./d20.mjs";
import { Conditional, createConditional, getConditionals } from "./model.mjs";

Hooks.once("init", () => {
  game.settings.register(MODULE_ID, STACK_ACTIONS_KEY, {
    name: "PF1C.Setting.StackActions.Name",
    hint: "PF1C.Setting.StackActions.Hint",
    scope: "world",
    config: true,
    type: new foundry.data.fields.BooleanField({ initial: true }),
  });

  adapter.register();
  d20.register();
  action.registerHooks();

  game.modules.get(MODULE_ID).api = { Conditional, collect, createConditional, getConditionals };
});
