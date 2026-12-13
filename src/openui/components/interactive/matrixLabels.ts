export type MatrixLanguage = "fr" | "en";

export const matrixLabels = {
  fr: {
    sole: "Seul critère", selected: "Choisi", leader: "En tête", personal: "Ajout", unranked: "Non notée",
    weight: (label: string) => "Poids de " + label,
    share: (value: number) => value + " %",
    score: (value: number) => value + " sur 100",
    tip: (name: string, direction: "up" | "down", value: number) =>
      name + " passe en tête " + (direction === "up" ? "au-dessus de " : "en dessous de ") + value,
    remove: (name: string) => "Retirer " + name,
    addForm: "Ajouter une option", name: "Nom de l’option", context: "Détail de l’option", highlight: "Point fort de l’option",
    note: (label: string) => "Note pour " + label,
    unscored: "Option non notée", noOptions: "Ajoute une option pour comparer.",
    weights: "Priorités", balance: "Équilibrer", makeWinner: "Passer en tête", restore: "Rétablir",
    minimumShift: (label: string) => "Ajuste le moins possible les poids en favorisant " + label,
    against: (delta: number, rival: string) => delta === 0 ? "À égalité avec " + rival :
      Math.abs(delta) + (Math.abs(delta) === 1 ? " point" : " points") + (delta > 0 ? " de plus que " : " de moins que ") + rival,
    dominated: "Ne peut pas passer en tête en changeant les poids.",
  },
  en: {
    sole: "Only criterion", selected: "Selected", leader: "Leader", personal: "Custom", unranked: "Needs scores",
    weight: (label: string) => label + " weight",
    share: (value: number) => value + "%",
    score: (value: number) => value + " out of 100",
    tip: (name: string, direction: "up" | "down", value: number) =>
      name + " leads " + (direction === "up" ? "above " : "below ") + value,
    remove: (name: string) => "Remove " + name,
    addForm: "Add a decision option", name: "Option name", context: "Option price or meta", highlight: "Option highlight",
    note: (label: string) => label + " score",
    unscored: "Missing scores: not ranked.", noOptions: "Add another option to compare live.",
    weights: "Weights", balance: "Balanced", makeWinner: "Make #1", restore: "Restore",
    minimumShift: (label: string) => "Minimal weight shift emphasizing " + label,
    against: (delta: number, rival: string) => delta === 0 ? "Level with " + rival :
      Math.abs(delta) + (Math.abs(delta) === 1 ? " point " : " points ") + (delta > 0 ? "ahead of " : "behind ") + rival,
    dominated: "Trails on every mix.",
  },
} as const;

