// Reprints that carry the original card's number (Celebrations and 30th Celebration Classic Collections;
// numbers from TCGplayer). The catalogue numbers them CC001, 001 and so on.
export const REPRINTS = [
  ['cel25cc', 'Celebrations Classic Collection', 'CC', [
    ['Blastoise', '2/102'], ['Charizard', '4/102'], ['Venusaur', '15/102'], ['Imposter Professor Oak', '73/102'], ['Dark Gyarados', '8/82'],
    ['Here Comes Team Rocket!', '15/82'], ["Rocket's Zapdos", '15/132'], ["_____'s Pikachu", '24/53'], ['Cleffa', '20/111'], ['Shining Magikarp', '66/64'],
    ["Team Magma's Groudon", '9/95'], ["Rocket's Admin.", '86/109'], ['Mew ex', '88/92'], ['Gardevoir ex δ', '93/101'], ['Umbreon ☆', '17/17'],
    ['Claydol', '15/106'], ['Luxray GL LV.X', '109/111'], ['Garchomp C LV.X', '145/147'], ['Donphan', '107/123'], ['Reshiram', '113/114'],
    ['Zekrom', '114/114'], ['Mewtwo EX', '54/99'], ['Xerneas EX', '97/146'], ['M Rayquaza EX', '76/108'], ['Tapu Lele GX', '60/145'],
  ]],
  ['30th-c', '30th Classic Collection', '', [
    ['Charizard', '4/102'], ['Delcatty', '5/109'], ['Metagross δ', '11/113'], ['Genesect EX', '11/101'], ['Misty', '18/132'],
    ['Dark Tyranitar', '19/109'], ['Sneasel', '25/111'], ['Pikachu & Zekrom GX', '33/181'], ['Greninja BREAK', '41/122'], ['Uxie', '43/146'],
    ['Crobat G', '47/127'], ['Raikou', '50/185'], ['Buzzwole GX', '57/111'], ['Pikachu', '58/102'], ["Erika's Jigglypuff", '69/132'],
    ['Rayquaza EX', '85/124'], ['Solgaleo GX', '89/149'], ['Gengar', '94/102'], ['Darkrai & Cresselia LEGEND', '99/102'], ['Darkrai & Cresselia LEGEND', '100/102'],
    ['N', '101/101'], ['Palkia LV.X', '106/106'], ['M Gardevoir EX', '106/160'], ['Shining Celebi', '106/105'], ['Scizor ex', '108/115'],
    ['Mew VMAX', '114/264'], ['Arceus VSTAR', '123/172'], ['Zacian V', '138/202'], ['Lugia', '149/147'], ['Magikarp', '203/193'],
  ]],
].flatMap(([setId, setName, prefix, cards]) =>
  cards.map(([name, print], i) => {
    const [number, total] = print.split('/');
    return { id: `${setId}-${prefix}${String(i + 1).padStart(3, '0')}`, lang: 'en', name, number, setId, setName, setTotal: Number(total) };
  }),
);
