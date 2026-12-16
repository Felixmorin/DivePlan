export const families = ['Avant', 'Arrière', 'Renversé', 'Retourné'];
export const directionIntro = 'Mais cette année, tu avais surtout tendance à aller dans une certaine direction…';
export const jokes = [
    'On t’a dit d’aller de l’avant dans la vie. Tu as pris ça un peu trop au sérieux.',
    'Tu as tourné le dos à tes problèmes {nombre} fois.',
    'Pourquoi faire simple quand on peut tout renverser ?',
    'Même quand tu pars, tu ne peux pas t’empêcher de revenir. Le tremplin doit te manquer.'
];

export function directionTotals(rows: readonly { code: string; total: string | number }[]) {
    const counts = [0, 0, 0, 0];
    for (const row of rows) {
        const match = /^([1-4])[01]\d[ABCD]?$/i.exec(row.code?.trim());
        const n = Number(row.total);
        if (match && Number.isSafeInteger(n) && n > 0) counts[Number(match[1]) - 1] += n;
    }
    return counts.some(Boolean) ? counts.join(',') : null;
}

export function getDirection(snapshot: string | null, choice = 'auto', custom = '') {
    if (!snapshot || !/^\d+(,\d+){3}$/.test(snapshot)) return null;
    const counts = snapshot.split(',').map(Number);
    const total = counts.reduce((sum, n) => sum + n, 0);
    if (!total || !Number.isSafeInteger(total)) return null;
    // Stable tie-break in family code order.
    const index = /^[1-4]$/.test(choice) ? Number(choice) - 1 : counts.indexOf(Math.max(...counts));
    const n = counts[index];
    const count = n.toLocaleString('fr-CA');
    const share = n / total;
    const percent = share.toLocaleString('fr-CA', {style:'percent', maximumFractionDigits:1});
    const joke = (custom.trim() || jokes[index]).replaceAll('{nombre}', count);
    return {index, family: families[index], counts, n, count, total, share, percent, joke};
}
