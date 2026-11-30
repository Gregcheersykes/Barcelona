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
    'Vegetarian':  ['Meat', 'Seafood', 'Shellfish'],
    'Vegan':       ['Meat', 'Dairy', 'Egg', 'Seafood', 'Shellfish', 'Honey']
};

// Known sections in your preferred order, then any unexpected sections, then 'Other'
const SECTION_ORDER = ['Charcuterie & Cheese', 'Tapas', 'Salads', 'Large Plates', 'Desserts', 'Drinks'];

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

// Build the section headers + checkbox lists for a set of dishes.
// Used for BOTH sides of the card so they always look identical.
// Dishes with a `comments` array get the amber *comment (only the front side passes comments).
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

            const textSpan = document.createElement('span');
            textSpan.innerText = dish.dish_name;

            // Everything in this array gets struck out when the row is checked
            const struckElements = [textSpan];

            checkbox.addEventListener('change', function () {
                struckElements.forEach(el => {
                    el.style.textDecoration = this.checked ? 'line-through' : 'none';
                });
            });

            label.appendChild(checkbox);
            label.appendChild(textSpan);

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
        face.innerText = emptyText;
        return face;
    }

const title = document.createElement('h5');
title.innerHTML = titleText;  
title.style.marginBottom = '15px';
face.appendChild(title);
face.appendChild(buildDishSections(dishes));
return face;
}   

// 4. The function that runs when a button is clicked
async function handleAllergyClick(event) {
    // currentTarget is always the button, even if a child element was clicked
    const buttonText = event.currentTarget.innerText
        .replace(/\p{Extended_Pictographic}|\uFE0F|\u200D/gu, '')
        .trim();

    let searchAllergens = ALLERGEN_MAP[buttonText];
    if (!searchAllergens) {
        console.warn(`No mapping for button "${buttonText}". Searching for its literal text.`);
        searchAllergens = [buttonText];
    }

    console.log("Fetching dishes for: " + buttonText);

    // 5. Two queries at once:
    //    (a) dishes that match the allergen (with each link's modification comment)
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

    // Find the container, clear old results, and make it visible
    const resultsContainer = document.getElementById('results-container');
    resultsContainer.innerHTML = '';
    resultsContainer.style.display = 'block';

    // If EITHER query failed, show an error rather than a possibly wrong list
    if (unsafeResult.error || allResult.error) {
        const err = unsafeResult.error || allResult.error;
        console.error("Error fetching data:", err.message || err);
        resultsContainer.innerText = 'Error fetching data.';
        resultsContainer.scrollIntoView({ behavior: 'smooth' });
        return;
    }

    // 6. Remove duplicates by ID and gather the modification comments.
    //    Only comments on allergens that match THIS search are kept, so a tree nut
    //    comment never shows up under Dairy (and vice versa).
    const uniqueDishesMap = new Map();
    (unsafeResult.data || []).forEach(dish => {
        if (uniqueDishesMap.has(dish.id)) return;

        const comments = (dish.dish_allergens || [])
            .filter(link => link.allergens && searchAllergens.includes(link.allergens.allergen_name))
            .map(link => (link.comment || '').trim())
            .filter(Boolean);

        uniqueDishesMap.set(dish.id, { ...dish, comments: [...new Set(comments)] });
    });

    const unsafeDishes = sortByName(Array.from(uniqueDishesMap.values()));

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
    `<strong>Unsafe Items:</strong> Cross off or modify the following items on the menu for <strong>${buttonText}</strong> restrictions.<br><br>Take note of any chef comments highlighted with asterisks.`,
    `<br><br>No unsafe items found for ${buttonText}.`,
    unsafeDishes
);

    const back = buildFace(
        'flip-back',
        `<strong>Safe Items:</strong> Make a note of these items on the menu for <strong>${buttonText}</strong> restrictions:`, 
        `No safe items found for ${buttonText}.`,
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
    if (window.ResizeObserver) {
        const observer = new ResizeObserver(fitCardHeight);
        observer.observe(front);
        observer.observe(back);
    }

    resultsContainer.scrollIntoView({ behavior: 'smooth' });
}

// 9. Attach the listener to your buttons
const buttons = document.querySelectorAll('.allergy-btn');
buttons.forEach(button => {
    button.addEventListener('click', handleAllergyClick);
});

document.getElementById('year').textContent = new Date().getFullYear();

validateAllergenNames();
