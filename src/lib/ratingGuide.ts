/** The Rating tips page's description of each whole score, on each scale. */

export type Scale = 'enjoyment' | 'value'

export const SCALE_GUIDE: Record<Scale, { title: string; body: string }[]> = {
  enjoyment: [
    { title: 'Undrinkable', body: "Faulty or just awful. You'd pour it out." },
    { title: 'Poor', body: 'You finished it to be polite.' },
    { title: 'Forgettable', body: 'Drinkable, nothing more.' },
    { title: 'Not quite', body: "A few nice notes, but it doesn't come together." },
    { title: 'Fine', body: "You'd drink it if poured, then forget it." },
    { title: 'Pleasant', body: "You liked it, but wouldn't seek it out." },
    { title: 'Good', body: "You'd happily drink it again." },
    { title: 'Really good', body: "You'd order it on purpose." },
    { title: 'Excellent', body: 'A bottle you remember.' },
    { title: 'The best', body: "The top of your scale. You'd go out of your way for it." },
  ],
  value: [
    { title: 'A rip-off', body: "You'd never pay that again." },
    { title: 'Overpriced', body: 'A cheaper bottle would have done the same.' },
    { title: 'Pricey for what it is', body: 'You expected more for the money.' },
    { title: 'Hard to justify', body: 'Some good things, but not at this price.' },
    { title: 'Fair', body: 'About what the price suggests.' },
    { title: 'Decent', body: 'A bit more than you paid for.' },
    { title: 'Good value', body: "You'd buy it again at this price." },
    { title: 'Great value', body: "You'd point a friend to it." },
    { title: 'A steal', body: "You'd grab another when you see it." },
    { title: 'Unbeatable', body: "The best you've had for the money. You'd stock up." },
  ],
}
