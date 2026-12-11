// The desktop app refreshes this offline list from the key's project on provider selection.
export const abliterationDefaults = {
  writing: 'abliterated-model-large-v2',
  editing: 'abliterated-model-large-flash',
}
export const abliterationModels = [
  ...Object.values(abliterationDefaults),
  'abliterated-model',
  'abliterated-model-large',
]
export function abliterationEfforts(model) {
  switch (model) {
    case 'abliterated-model-large-v2':
      return ['default', 'low', 'high', 'max']
    case 'abliterated-model-large':
      return ['default', 'none', 'high', 'max']
    case 'abliterated-model-large-flash':
      return ['default', 'none', 'low', 'high', 'max']
    default:
      return ['default', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']
  }
}
