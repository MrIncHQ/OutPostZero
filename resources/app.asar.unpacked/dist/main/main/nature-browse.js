"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.FISH_CLASSES = void 0;
exports.browseFilter = browseFilter;
exports.browsePack = browsePack;
exports.preferPhotoRecords = preferPhotoRecords;
// Browse groups shown as chips in the Nature Library. Packs store one category
// per species (Birds, Mammals, Plants, ...), so umbrella groups such as
// "Animals" must expand to every category they contain.
const ANIMAL_CATEGORIES = ['Animals', 'Birds', 'Mammals', 'Reptiles', 'Amphibians', 'Fish', 'Insects', 'Arachnids'];
const PLANT_CATEGORIES = ['Plants', 'Trees'];
// Catalogue of Life places most fishes in classes that 2026.08 and earlier
// taxonomy packs filed under the generic "Animals" category.
exports.FISH_CLASSES = ['Actinopterygii', 'Actinopteri', 'Teleostei', 'Chondrostei', 'Holostei', 'Cladistia', 'Elasmobranchii', 'Holocephali', 'Chondrichthyes', 'Myxini', 'Petromyzonti', 'Hyperoartia', 'Dipnoi', 'Coelacanthi'];
// "Tree" is a growth form, not a taxon. These classes, families, and genera are
// predominantly trees, which keeps the group useful without claiming that every
// member is a tree.
const TREE_CLASSES = ['Pinopsida', 'Ginkgoopsida'];
const TREE_FAMILIES = ['Pinaceae', 'Cupressaceae', 'Araucariaceae', 'Podocarpaceae', 'Taxaceae', 'Sciadopityaceae', 'Ginkgoaceae', 'Fagaceae', 'Betulaceae',
    'Juglandaceae', 'Platanaceae', 'Magnoliaceae', 'Dipterocarpaceae', 'Myristicaceae', 'Nothofagaceae', 'Casuarinaceae', 'Arecaceae', 'Hamamelidaceae', 'Altingiaceae'];
const TREE_GENERA = ['Acer', 'Aesculus', 'Ailanthus', 'Albizia', 'Catalpa', 'Celtis', 'Cercis', 'Cinnamomum', 'Citrus', 'Cornus', 'Crataegus', 'Diospyros', 'Eucalyptus',
    'Fraxinus', 'Gleditsia', 'Ilex', 'Liriodendron', 'Malus', 'Mangifera', 'Morus', 'Nyssa', 'Olea', 'Persea', 'Populus', 'Prunus', 'Pyrus', 'Robinia', 'Salix',
    'Sassafras', 'Sorbus', 'Tilia', 'Ulmus', 'Acacia', 'Ceiba', 'Corymbia', 'Ficus', 'Swietenia', 'Tectona', 'Terminalia'];
function placeholders(values) { return values.map(() => '?').join(', '); }
function browseFilter(group) {
    const value = group.trim();
    const key = value.toLocaleLowerCase();
    if (!value)
        return { where: '1 = 1', params: [] };
    if (key === 'animals')
        return { where: `s.category IN (${placeholders(ANIMAL_CATEGORIES)})`, params: ANIMAL_CATEGORIES };
    if (key === 'plants')
        return { where: `s.category IN (${placeholders(PLANT_CATEGORIES)})`, params: PLANT_CATEGORIES };
    if (key === 'fish')
        return { where: `(s.category = 'Fish' OR (s.category = 'Animals' AND s.class IN (${placeholders(exports.FISH_CLASSES)})))`, params: exports.FISH_CLASSES };
    if (key === 'trees') {
        return {
            where: `(s.category = 'Trees' OR (s.category = 'Plants' AND (s.class IN (${placeholders(TREE_CLASSES)}) OR s.family IN (${placeholders(TREE_FAMILIES)}) OR s.genus IN (${placeholders(TREE_GENERA)}))))`,
            params: [...TREE_CLASSES, ...TREE_FAMILIES, ...TREE_GENERA],
        };
    }
    return { where: 's.category = ?', params: [value] };
}
const COLUMNS = `s.id, s.scientific_name, s.common_name, s.rank, s.category, s.family, s.regional_status,
  (SELECT id FROM species_images WHERE species_id = s.id ORDER BY sort_order LIMIT 1) image_id`;
const NAMED = `COALESCE(s.common_name, '') <> '' AND s.common_name <> s.scientific_name`;
function byDisplayName(left, right) {
    return String(left.common_name || left.scientific_name).localeCompare(String(right.common_name || right.scientific_name), undefined, { sensitivity: 'base' });
}
const imageCache = new WeakMap();
function packHasImages(database) {
    let cached = imageCache.get(database);
    if (cached === undefined) {
        cached = Boolean(database.prepare('SELECT 1 FROM species_images LIMIT 1').get());
        imageCache.set(database, cached);
    }
    return cached;
}
/**
 * Returns rows for one pack in the order a person browsing expects: species
 * with reference photographs, then species with a real common name, then
 * remaining species-rank names. Each tier is a bounded LIMIT query without a
 * global ORDER BY so that multi-million-row taxonomy packs on removable drives
 * stop scanning as soon as enough useful rows are found.
 */
function browsePack(database, group, limit) {
    const filter = browseFilter(group);
    const rows = [];
    const seen = new Set();
    const take = (condition) => {
        const remaining = limit - rows.length;
        if (remaining <= 0)
            return;
        const tier = database.prepare(`SELECT ${COLUMNS} FROM species s WHERE ${filter.where} AND ${condition} LIMIT ?`).all(...filter.params, remaining);
        tier.sort(byDisplayName);
        for (const row of tier) {
            const id = String(row.id);
            if (!seen.has(id)) {
                seen.add(id);
                rows.push(row);
            }
        }
    };
    if (packHasImages(database))
        take('EXISTS (SELECT 1 FROM species_images i WHERE i.species_id = s.id)');
    take(NAMED);
    take(`s.rank = 'species'`);
    return rows;
}
/**
 * Merges results from several packs: one record per scientific name (keeping
 * a photographed record over an unphotographed one), photographed species
 * first, then the original order. Applied before the limit so that a large
 * taxonomy pack can never crowd photo-guide species out of the results.
 */
function preferPhotoRecords(records, limit) {
    const selected = new Map();
    for (const record of records) {
        const key = record.scientificName.normalize('NFKC').toLocaleLowerCase();
        const current = selected.get(key);
        if (!current || (!current.imageId && record.imageId))
            selected.set(key, record);
    }
    return [...selected.values()].sort((left, right) => Number(!left.imageId) - Number(!right.imageId)).slice(0, limit);
}
