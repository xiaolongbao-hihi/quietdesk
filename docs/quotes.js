/* Wording and film / series labels supplied by the user. */
globalThis.DeskQuotes = (() => {
  const entries = [
    {
      text: 'Hope is a good thing, maybe the best of things, and no good thing ever dies.',
      source: '《肖申克的救赎》', sourceEn: 'The Shawshank Redemption'
    },
    {
      text: 'I figure life is a gift and I don’t intend on wasting it.',
      source: '《泰坦尼克号》', sourceEn: 'Titanic'
    },
    {
      text: 'Just keep swimming.',
      source: '《海底总动员》', sourceEn: 'Finding Nemo'
    },
    {
      text: 'Our lives are defined by opportunities, even the ones we miss.',
      source: '《本杰明・巴顿奇事》', sourceEn: 'The Curious Case of Benjamin Button'
    },
    {
      text: 'Life is beautiful.',
      source: '《美丽人生》', sourceEn: 'Life Is Beautiful'
    },
    {
      text: 'We can’t choose where we come from, but we can choose where we go from there.',
      source: '《绿皮书》', sourceEn: 'Green Book'
    },
    {
      text: 'It’s okay to be different. That’s what makes you special.',
      source: '《生活大爆炸》', sourceEn: 'The Big Bang Theory'
    }
  ];

  function forDate(date = new Date()) {
    // A local calendar day has a stable index, including across daylight saving.
    const day = Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000);
    return entries[((day % entries.length) + entries.length) % entries.length];
  }

  return { forDate };
})();
