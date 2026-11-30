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

    // 5. Ask Supabase for matching dishes. We go through the dish_allergens link table
    //    so we can also pull each link's modification comment.
    const { data, error } = await supabaseClient
        .from('dishes')
        .select('id, dish_name, menu_section, dish_allergens!inner(comment, allergens!inner(allergen_name))')
        .in('dish_allergens.allergens.allergen_name', searchAllergens);

    // Find the container, clear old results, and make it visible
    const resultsContainer = document.getElementById('results-container');
    resultsContainer.innerHTML = '';
    resultsContainer.style.display = 'block';

    if (error) {
        console.error("Error fetching data:", error.message || error);
        resultsContainer.innerText = 'Error fetching data.';
    } else {
        // 6. Remove duplicates by ID and gather the modification comments.
        //    Only comments on allergens that match THIS search are kept, so a tree nut
        //    comment never shows up under Dairy (and vice versa).
        const uniqueDishesMap = new Map();
        (data || []).forEach(dish => {
            if (uniqueDishesMap.has(dish.id)) return;

            const comments = (dish.dish_allergens || [])
                .filter(link => link.allergens && searchAllergens.includes(link.allergens.allergen_name))
                .map(link => (link.comment || '').trim())
                .filter(Boolean);

            uniqueDishesMap.set(dish.id, { ...dish, comments: [...new Set(comments)] });
        });

        const unsafeDishes = Array.from(uniqueDishesMap.values())
            .sort((a, b) => a.dish_name.localeCompare(b.dish_name, undefined, { sensitivity: 'base' }));


        if (unsafeDishes.length === 0) {
            resultsContainer.innerText = `No unsafe items found for ${buttonText}.`;
        } else {
            // Create a title
            const title = document.createElement('h5');
            title.innerText = `Cross off or modify the following items on the menu for ${buttonText}:`;
            title.style.marginBottom = '15px';
            resultsContainer.appendChild(title);

            // Group dishes by menu_section
            const groupedDishes = {};
            unsafeDishes.forEach(dish => {
                const section = dish.menu_section || 'Other';
                if (!groupedDishes[section]) {
                    groupedDishes[section] = [];
                }
                groupedDishes[section].push(dish);
            });

            // Known sections in your preferred order, then any unexpected sections, then 'Other'
            const sectionOrder = ['Charcuterie & Cheese', 'Tapas', 'Salads', 'Large Plates', 'Desserts', 'Drinks'];
            const orderedSections = [
                ...sectionOrder,
                ...Object.keys(groupedDishes).filter(s => !sectionOrder.includes(s) && s !== 'Other'),
                'Other'
            ];

            // Render each section
            orderedSections.forEach(section => {
                if (groupedDishes[section] && groupedDishes[section].length > 0) {
                    // Create H2 Header
                    const header = document.createElement('h2');
                    header.innerText = section;
                    header.style.marginTop = '20px';
                    header.style.marginBottom = '10px';
                    resultsContainer.appendChild(header);

                    // Create the list for this section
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

                        const hasComment = dish.comments.length > 0;

                        // Dish name only
                        const textSpan = document.createElement('span');
                        textSpan.innerText = dish.dish_name;

                        // Everything in this array gets struck out when the row is checked
                        const struckElements = [textSpan];

                        checkbox.addEventListener('change', function() {
                            struckElements.forEach(el => {
                                el.style.textDecoration = this.checked ? 'line-through' : 'none';
                            });
                        });

                        label.appendChild(checkbox);
                        label.appendChild(textSpan);

                        // Modification comment (struck out along with the name)
                        if (hasComment) {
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

                    resultsContainer.appendChild(list);
                }
            });
        }
    }

    resultsContainer.scrollIntoView({ behavior: 'smooth' });
}

// 7. Attach the listener to your buttons
const buttons = document.querySelectorAll('.allergy-btn');
buttons.forEach(button => {
    button.addEventListener('click', handleAllergyClick);
});

document.getElementById('year').textContent = new Date().getFullYear();

validateAllergenNames();
