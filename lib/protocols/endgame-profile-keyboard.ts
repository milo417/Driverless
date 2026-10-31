// Report0 profile-page vocabulary qualified through the shipped UI conversion and serializer.
// This finite set intentionally excludes other mapped/unknown usages and standalone modifiers.
const extraKeys:readonly (readonly [number,string])[] = [
  [57,'Caps Lock'],
  [58,'F1'],[59,'F2'],[60,'F3'],[61,'F4'],[62,'F5'],[63,'F6'],
  [64,'F7'],[65,'F8'],[66,'F9'],[67,'F10'],[68,'F11'],[69,'F12'],
  [70,'Print Screen'],[71,'Scroll Lock'],[72,'Pause'],
  [73,'Insert'],[74,'Home'],[75,'Page Up'],[76,'Delete'],[77,'End'],[78,'Page Down'],
  [79,'Right Arrow'],[80,'Left Arrow'],[81,'Down Arrow'],[82,'Up Arrow'],
  [104,'F13'],[105,'F14'],[106,'F15'],[107,'F16'],[108,'F17'],[109,'F18'],
  [110,'F19'],[111,'F20'],[112,'F21'],[113,'F22'],[114,'F23'],[115,'F24'],
];
const baselineKeys:readonly (readonly [number,string])[] = Array.from({length:41},(_,index) => {
  const usage = index+4;
  const text = usage <= 29 ? String.fromCharCode(65+index) : usage <= 39 ? String((usage-29)%10) : ['Enter','Escape','Backspace','Tab','Space'][usage-40];
  return [usage,text] as const;
});
const usages = new Set([...baselineKeys,...extraKeys].map(([usage]) => usage));
export const ENDGAME_PROFILE_KEYS = [...baselineKeys,...extraKeys].map(([usage,text]) => ({usage,label:{zh:text,en:text}}));
export function validEndgameProfileKeyboardUsage(usage:unknown):usage is number {
  return typeof usage === 'number' && Number.isInteger(usage) && usages.has(usage);
}
