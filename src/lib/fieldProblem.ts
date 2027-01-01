/** What is wrong with a value the form can't save, in the app's own words. */
export function fieldProblem({ name, validity, validationMessage }: Pick<HTMLInputElement, 'name' | 'validity' | 'validationMessage'>): string {
  if (name === 'vintage') return 'The vintage is a year from 1900 to 2100.'
  if (name === 'price') {
    if (validity.stepMismatch) return 'A price has two decimals at most, like 12.50.'
    if (validity.rangeUnderflow) return "A price can't be below 0."
    return 'A price is a number, like 12.50.'
  }
  if (name === 'again-on') return validity.rangeOverflow ? "That date hasn't come yet." : "That date isn't complete."
  return validationMessage
}
