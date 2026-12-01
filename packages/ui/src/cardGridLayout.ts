export const cardGridLayout = {
  listStyle: 'none',
  margin: '0',
  padding: '0',
  display: 'grid',
  gridTemplateColumns:
    'repeat(auto-fill, minmax(min(100%, max(token(sizes.card.min), calc((100% - token(spacing.cardGrid.gap)) / 2))), 1fr))',
  gap: 'cardGrid.gap'
} as const;
