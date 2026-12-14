// 1. Connect to your Supabase Database
const supabaseUrl = 'https://xhxdtnkphgzyfxobybfu.supabase.co';
const supabaseKey = 'sb_publishable_RiNMmiLoRH0SFHO-u1i_FQ_JAkGdtQL';
const supabaseClient = supabase.createClient(supabaseUrl, supabaseKey);

// 2. Map each button label to the allergen_name values stored in the database.
//    If a database name differs from the button text, change it here (right side only).
const ALLERGEN_MAP = {
    'Sesame':      ['Sesame'],
    'Egg':         ['Egg'],
    'Soy':         ['Soy'],
    'Tree Nut':    ['Tree Nut'],
    'Shellfish':   ['Shellfish'],
    'Seafood':     ['Seafood'],
    'Gluten':      ['Gluten'],
    'Dairy':       ['Dairy'],
    'Nightshade':  ['Nightshade'],
    'Allium':      ['Allium'],
    'Honey':       ['Honey'],
    'Vegetarian':  ['Meat', 'Seafood', 'Shellfish'],
    'Vegan':       ['Meat', 'Dairy', 'Egg', 'Seafood', 'Shellfish', 'Honey']
};

// Buttons that can't be selected together in multiselect (selecting one swaps out the other)
const EXCLUSIVE = {
    'Vegan': 'Vegetarian',
    'Vegetarian': 'Vegan'
};

// Diet buttons: their own emoji (broccoli, carrot) would be confusing next to a dish that
// contains meat or dairy, so dish rows show the emoji of the ingredient that flagged them.
const DIET_LABELS = ['Vegan', 'Vegetarian'];

// Emoji for allergens that have no button of their own. Every allergen that does have a
// button picks up that button's emoji automatically (see below).
const EMOJI_BY_ALLERGEN = { 'Meat': '🥩' };

// Known sections in your preferred order, then any unexpected sections, then 'Other'
const SECTION_ORDER = ['Charcuterie & Cheese', 'Tapas', 'Salads', 'Large Plates', 'Desserts', 'Drinks'];

// ---------- State ----------
// 'single'        : tap an allergy and results show right away (one at a time)
// 'multi-edit'    : Multiselect is on; taps add/remove allergies; the button reads "Done"
// 'multi-results' : Done was pressed; combined results are showing; the button reads "Clear"
let mode = 'single';
const selected = [];          // button labels, in the order they were tapped
let renderToken = 0;          // lets us ignore a slow response after the selection has changed
let currentObserver = null;   // ResizeObserver for the card currently on screen

// ---------- Page elements ----------
const buttons = Array.from(document.querySelectorAll('.allergy-btn'));
const multiWrap = document.getElementById('multi-wrap');
const multiBtn = document.getElementById('multi-btn');
const multiIcon = document.getElementById('multi-icon');
const multiLabel = document.getElementById('multi-label');
const resultsContainer = document.getElementById('results-container');

// Read each button's label and emoji straight from the HTML, so they can't drift apart
const EMOJI_BY_LABEL = {};
const buttonLabels = new Map();   // button element -> label
buttons.forEach(btn => {
    const label = btn.innerText
        .replace(/\p{Extended_Pictographic}|\uFE0F|\u200D/gu, '')
        .trim();
    const emojiMatch = btn.innerText.match(/\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*/u);
    buttonLabels.set(btn, label);
    EMOJI_BY_LABEL[label] = emojiMatch ? emojiMatch[0] : '';
    btn.setAttribute('aria-pressed', 'false');
});

// Each allergen takes the emoji of its own button (Dairy -> 🥛, Honey -> 🍯, ...).
// Vegan and Vegetarian are skipped: their emoji stand for a diet, not an ingredient.
Object.keys(EMOJI_BY_LABEL).forEach(label => {
    if (DIET_LABELS.includes(label) || !EMOJI_BY_LABEL[label]) return;
    (ALLERGEN_MAP[label] || [label]).forEach(name => {
        EMOJI_BY_ALLERGEN[name] = EMOJI_BY_LABEL[label];
    });
});

// 3. On page load, compare the map against the database and warn in the console
//    if any allergen name isn't found (a mismatch would silently return no results).
async function validateAllergenNames() {
    const { data, error } = await supabaseClient
        .from('allergens')
        .select('allergen_name');

    if (error) {
        console.warn('Could not validate allergen names:', error.message || error);
        return;
    }

    const dbNames = new Set((data || []).map(row => row.allergen_name));
    const mappedNames = new Set(Object.values(ALLERGEN_MAP).flat());

    mappedNames.forEach(name => {
        if (!dbNames.has(name)) {
            console.warn(`MISMATCH: "${name}" is not in the allergens table. Buttons using it will return nothing.`);
        }
    });
}

// Sort dishes A–Z by name
function sortByName(dishes) {
    return [...dishes].sort((a, b) =>
        a.dish_name.localeCompare(b.dish_name, undefined, { sensitivity: 'base' }));
}

// ["Tree Nut"] -> "Tree Nut"
// ["Tree Nut", "Soy"] -> "Tree Nut and Soy"
// ["Tree Nut", "Soy", "Dairy"] -> "Tree Nut, Soy, and Dairy"
function joinLabels(labels) {
    if (labels.length <= 2) return labels.join(' and ');
    return labels.slice(0, -1).join(', ') + ', and ' + labels[labels.length - 1];
}

// Build the section headers + checkbox lists for a set of dishes.
// Used for BOTH sides of the card so they always look identical.
// Dishes with a `comments` array get the amber *comment, and dishes with a `flags`
// array (allergen names) get small emoji showing which ingredients flagged them
// (only the front side passes these; `flags` is only filled for 2+ selections or Vegan/Vegetarian).
function buildDishSections(dishes) {
    const fragment = document.createDocumentFragment();

    // Group dishes by menu_section
    const groupedDishes = {};
    dishes.forEach(dish => {
        const section = dish.menu_section || 'Other';
        if (!groupedDishes[section]) {
            groupedDishes[section] = [];
        }
        groupedDishes[section].push(dish);
    });

    const orderedSections = [
        ...SECTION_ORDER,
        ...Object.keys(groupedDishes).filter(s => !SECTION_ORDER.includes(s) && s !== 'Other'),
        'Other'
    ];

    orderedSections.forEach(section => {
        if (!groupedDishes[section] || groupedDishes[section].length === 0) return;

        // Section header
        const header = document.createElement('h2');
        header.innerText = section;
        header.style.marginTop = '20px';
        header.style.marginBottom = '10px';
        fragment.appendChild(header);

        // List for this section
        const list = document.createElement('ul');
        list.style.paddingLeft = '20px';
        list.style.listStyle = 'none';
        list.style.marginBottom = '15px';

        groupedDishes[section].forEach(dish => {
            const listItem = document.createElement('li');
            listItem.style.marginBottom = '5px';

            // display:block makes the whole row clickable, not just the text
            const label = document.createElement('label');
            label.style.cursor = 'pointer';
            label.style.display = 'block';

            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.style.marginRight = '10px';

            // The last word of the dish name and the emoji share a no-wrap wrapper, so the
            // emoji can never drop to its own line. Earlier words still wrap normally.
            const words = dish.dish_name.trim().split(/\s+/);
            const lastWord = words.pop();

            const headSpan = document.createElement('span');
            headSpan.textContent = words.length ? words.join(' ') + ' ' : '';

            const lastSpan = document.createElement('span');
            lastSpan.textContent = lastWord;

            const nameWrap = document.createElement('span');
            nameWrap.style.whiteSpace = 'nowrap';
            nameWrap.appendChild(lastSpan);

            // Everything in this array gets struck out when the row is checked
            const struckElements = [headSpan, lastSpan];

            checkbox.addEventListener('change', function () {
                struckElements.forEach(el => {
                    el.style.textDecoration = this.checked ? 'line-through' : 'none';
                });
            });

            label.appendChild(checkbox);
            label.appendChild(headSpan);
            label.appendChild(nameWrap);

            // Which ingredients flagged this dish: one emoji each, no repeats, in the order
            // the allergies were tapped. Left un-struck so the reason stays visible after
            // the dish is crossed off.
            const flagNames = (dish.flags || []).filter(name => EMOJI_BY_ALLERGEN[name]);
            const flagEmoji = [...new Set(flagNames.map(name => EMOJI_BY_ALLERGEN[name]))];
            if (flagEmoji.length > 0) {
                const sourceSpan = document.createElement('span');
                sourceSpan.textContent = flagEmoji.join('');
                sourceSpan.setAttribute('role', 'img');
                sourceSpan.setAttribute('aria-label', 'Contains ' + joinLabels(flagNames));
                sourceSpan.title = joinLabels(flagNames);
                sourceSpan.style.marginLeft = '8px';
                nameWrap.appendChild(sourceSpan);
            }

            // Modification comment (struck out along with the name)
            if (dish.comments && dish.comments.length > 0) {
                const commentSpan = document.createElement('span');
                commentSpan.innerText = dish.comments.map(c => '*' + c).join('  ');
                commentSpan.style.marginLeft = '8px';
                commentSpan.style.color = '#fbbf24';
                commentSpan.style.fontStyle = 'italic';
                label.appendChild(commentSpan);
                struckElements.push(commentSpan);
            }

            listItem.appendChild(label);
            list.appendChild(listItem);
        });

        fragment.appendChild(list);
    });

    return fragment;
}

// Build one face of the card (title + dish list, or a message if there are no dishes)
function buildFace(faceClass, titleText, emptyText, dishes) {
    const face = document.createElement('div');
    face.className = `flip-face ${faceClass}`;

    if (dishes.length === 0) {
        face.innerHTML = emptyText;
        return face;
    }

    const title = document.createElement('h5');
    title.innerHTML = titleText;
    title.style.marginBottom = '15px';
    face.appendChild(title);
    face.appendChild(buildDishSections(dishes));
    return face;
}

// Remove the results card and cancel any lookup that's still in flight
function hideResults() {
    renderToken++;
    if (currentObserver) {
        currentObserver.disconnect();
        currentObserver = null;
    }
    resultsContainer.innerHTML = '';
    resultsContainer.style.display = 'none';
}

// 4. Look up and draw the results for everything in `selected`
async function showResults() {
    const labels = [...selected];
    if (labels.length === 0) return;

    const myToken = ++renderToken;
    // Emoji show with 2+ selections, or whenever Vegan/Vegetarian is selected (there the emoji
    // tell you WHY a dish is on the list: meat, dairy, egg...). One plain allergy needs none.
    const showEmoji = labels.length > 1 || labels.some(label => DIET_LABELS.includes(label));
    const list = joinLabels(labels);

    // allergen_name -> the selected button labels that include it
    // (e.g. "Dairy" -> ["Dairy", "Vegan"] if both are selected)
    const allergenToLabels = new Map();
    labels.forEach(label => {
        (ALLERGEN_MAP[label] || [label]).forEach(name => {
            if (!allergenToLabels.has(name)) allergenToLabels.set(name, []);
            allergenToLabels.get(name).push(label);
        });
    });
    const searchAllergens = Array.from(allergenToLabels.keys());

    console.log('Fetching dishes for: ' + list);

    // 5. Two queries at once:
    //    (a) dishes that match ANY selected allergen (with each link's modification comment)
    //    (b) every dish on the menu, so we can work out the inverse ("safe") list
    const [unsafeResult, allResult] = await Promise.all([
        supabaseClient
            .from('dishes')
            .select('id, dish_name, menu_section, dish_allergens!inner(comment, allergens!inner(allergen_name))')
            .in('dish_allergens.allergens.allergen_name', searchAllergens),
        supabaseClient
            .from('dishes')
            .select('id, dish_name, menu_section')
    ]);

    // The selection changed (or was cleared) while we were waiting: drop this result
    if (myToken !== renderToken) return;

    // Clear old results and make the container visible
    resultsContainer.innerHTML = '';
    resultsContainer.style.display = 'block';

    // If EITHER query failed, show an error rather than a possibly wrong list
    if (unsafeResult.error || allResult.error) {
        const err = unsafeResult.error || allResult.error;
        console.error('Error fetching data:', err.message || err);
        resultsContainer.innerText = 'Error fetching data.';
        resultsContainer.scrollIntoView({ behavior: 'smooth' });
        return;
    }

    // 6. Merge duplicates by ID, collecting which selected allergies flagged each dish
    //    and the modification comments. Only comments on allergens that match THIS
    //    search are kept, so a tree nut comment never shows up under Dairy (and vice versa).
    //    Each comment is prefixed with its allergy, e.g. "Tree Nut: sub almonds".
    const uniqueDishesMap = new Map();
    (unsafeResult.data || []).forEach(dish => {
        let entry = uniqueDishesMap.get(dish.id);
        if (!entry) {
            entry = {
                id: dish.id,
                dish_name: dish.dish_name,
                menu_section: dish.menu_section,
                nameSet: new Set(),
                commentList: []
            };
            uniqueDishesMap.set(dish.id, entry);
        }

        (dish.dish_allergens || []).forEach(link => {
            const name = link.allergens && link.allergens.allergen_name;
            const matched = allergenToLabels.get(name);
            if (!matched) return;

            entry.nameSet.add(name);

            const comment = (link.comment || '').trim();
            if (comment) {
                entry.commentList.push(`${matched.join('/')}: ${comment}`);
            }
        });
    });

    // Allergen names in the order the allergies were tapped (drives the emoji order)
    const orderFlags = nameSet => {
        const ordered = [];
        labels.forEach(label => {
            (ALLERGEN_MAP[label] || [label]).forEach(name => {
                if (nameSet.has(name) && !ordered.includes(name)) ordered.push(name);
            });
        });
        return ordered;
    };

    const unsafeDishes = sortByName(Array.from(uniqueDishesMap.values()).map(entry => ({
        id: entry.id,
        dish_name: entry.dish_name,
        menu_section: entry.menu_section,
        comments: [...new Set(entry.commentList)],
        flags: showEmoji ? orderFlags(entry.nameSet) : []
    })));

    // 7. The inverse: every dish whose id is NOT in the unsafe list
    const unsafeIds = new Set(unsafeDishes.map(d => d.id));
    const safeDishes = sortByName((allResult.data || []).filter(d => !unsafeIds.has(d.id)));

    // 8. Build the flip card. The button flips it; both faces share the same grid cell
    //    so the card is as tall as the taller side.
    const flipRow = document.createElement('div');
    flipRow.className = 'flip-row';

    const flipBtn = document.createElement('button');
    flipBtn.type = 'button';
    flipBtn.className = 'flip-btn';
    flipBtn.innerText = '↻';
    flipBtn.title = 'Flip to see what the guest CAN eat';
    flipBtn.setAttribute('aria-label', 'Flip to see what the guest can eat');
    flipBtn.setAttribute('aria-pressed', 'false');
    flipRow.appendChild(flipBtn);

    const scene = document.createElement('div');
    scene.className = 'flip-scene';

    const card = document.createElement('div');
    card.className = 'flip-card';

    const front = buildFace(
        'flip-front',
        `<strong>Unsafe Items:</strong> Cross off or modify the following items on the menu for <strong>${list}</strong> restrictions.<br><br>Take note of any chef comments highlighted with asterisks in yellow.`,
        `<br><br>No unsafe items found for ${list}.`,
        unsafeDishes
    );

    // Mirrors the front side's layout: instruction sentence, then a note on its own line.
    // The "reverse side" note appears on this (flip) side only.
    const backIntro = (labels.length === 1
        ? `<strong>Safe Items:</strong> Make a note of these items on the menu for safe <strong>${list}</strong> items.`
        : `<strong>Safe Items:</strong> Make a note of these items on the menu that are safe for <strong>${list}</strong> restrictions.`)
        + '<br><br>See reverse side for possible modification comments in yellow from chef.';

    const back = buildFace(
        'flip-back',
        backIntro,
        `No safe items found for ${list}.`,
        safeDishes
    );

    back.inert = true; // hidden side can't be tabbed to or tapped

    card.appendChild(front);
    card.appendChild(back);
    scene.appendChild(card);

    // Size the card to whichever side is showing, so the border box fits that list
    function fitCardHeight() {
        const active = card.classList.contains('is-flipped') ? back : front;
        card.style.height = active.offsetHeight + 'px';
    }

    flipBtn.addEventListener('click', () => {
        const flipped = card.classList.toggle('is-flipped');
        flipBtn.classList.toggle('is-flipped', flipped);
        flipBtn.setAttribute('aria-pressed', String(flipped));

        const nextLabel = flipped
            ? 'Flip to see what to cross off'
            : 'Flip to see what the guest can eat';
        flipBtn.title = nextLabel;
        flipBtn.setAttribute('aria-label', nextLabel);

        front.inert = flipped;
        back.inert = !flipped;

        fitCardHeight();
        resultsContainer.scrollIntoView({ behavior: 'smooth' });
    });

    resultsContainer.appendChild(flipRow);
    resultsContainer.appendChild(scene);

    // Measure now that it's on the page, and re-measure if text wraps differently
    // (screen rotation, fonts loading, etc.)
    fitCardHeight();
    if (currentObserver) currentObserver.disconnect();
    if (window.ResizeObserver) {
        currentObserver = new ResizeObserver(fitCardHeight);
        currentObserver.observe(front);
        currentObserver.observe(back);
    }

    resultsContainer.scrollIntoView({ behavior: 'smooth' });
}

// ---------- Selection + button appearance ----------

// Add or remove a label; Vegan and Vegetarian swap each other out
function toggleSelection(label) {
    const index = selected.indexOf(label);
    if (index > -1) {
        selected.splice(index, 1);
        return;
    }

    const rival = EXCLUSIVE[label];
    if (rival) {
        const rivalIndex = selected.indexOf(rival);
        if (rivalIndex > -1) selected.splice(rivalIndex, 1);
    }
    selected.push(label);
}

// Sync white borders, aria-pressed, and the Multiselect / Done / Clear button
function updateUI() {
    buttons.forEach(btn => {
        const isOn = selected.includes(buttonLabels.get(btn));
        btn.classList.toggle('is-selected', isOn);
        btn.setAttribute('aria-pressed', String(isOn));
    });

    const controls = {
        'single':        { icon: 'checklist', text: 'Multiselect' },
        'multi-edit':    { icon: 'check',     text: 'Done' },
        'multi-results': { icon: 'close',     text: 'Clear' }
    };
    multiIcon.textContent = controls[mode].icon;
    multiLabel.textContent = controls[mode].text;
    multiWrap.classList.toggle('is-sticky', mode !== 'single');
}

// 9. The function that runs when an allergy button is clicked
function handleAllergyClick(event) {
    const label = buttonLabels.get(event.currentTarget);

    if (mode === 'multi-edit' || mode === 'multi-results') {
        // Changing the selection after Done: hide the stale results and go back to editing
        if (mode === 'multi-results') {
            hideResults();
            mode = 'multi-edit';
        }
        toggleSelection(label);
        updateUI();
        return;
    }

    // Single mode: tapping the selected button again deselects it and hides the results
    if (selected.length === 1 && selected[0] === label) {
        selected.length = 0;
        hideResults();
        updateUI();
        return;
    }

    selected.length = 0;
    selected.push(label);
    updateUI();
    showResults();
}

// 10. Multiselect -> Done -> Clear
function handleMultiClick() {
    if (mode === 'single') {
        // Start fresh: drop any single selection that's showing
        selected.length = 0;
        hideResults();
        mode = 'multi-edit';
    } else if (mode === 'multi-edit') {
        if (selected.length === 0) {
            mode = 'single';          // Done with nothing picked just leaves multiselect
        } else {
            mode = 'multi-results';
            showResults();
        }
    } else {
        // Clear: remove every selection and the results card
        selected.length = 0;
        hideResults();
        mode = 'single';
    }
    updateUI();
}

// 11. Attach the listeners
buttons.forEach(button => {
    button.addEventListener('click', handleAllergyClick);
});
multiBtn.addEventListener('click', handleMultiClick);

document.getElementById('year').textContent = new Date().getFullYear();

updateUI();
validateAllergenNames();
