// 1. Connect to your Supabase Database
const supabaseUrl = '<unsafe_url>https://xhxdtnkphgzyfxobybfu.supabase.co'</unsafe_url>;
const supabaseKey = 'sb_publishable_RiNMmiLoRH0SFHO-u1i_FQ_JAkGdtQL';
const supabaseClient = supabase.createClient(supabaseUrl, supabaseKey);

// 2. The function that runs when a button is clicked
async function handleAllergyClick(event) {
    const buttonText = event.target.innerText.replace(/\p{Emoji}/gu, '').trim();        
    
    // Define what each button should actually search for in the database
    let searchAllergens = [buttonText]; // Default: just search the button name
    
    if (buttonText === 'Vegetarian') {
        searchAllergens = ['Meat'];
    } else if (buttonText === 'Vegan') {
        searchAllergens = ['Meat', 'Dairy', 'Egg', 'Seafood', 'Shellfish', 'Honey'];
    }
    
    console.log("Fetching dishes for: " + buttonText);

    // 3. Ask Supabase for the data directly from the 'dishes' table
    const { data, error } = await supabaseClient
        .from('dishes') 
        .select('id, dish_name, Menu_Section, allergens!inner(*)')
        .in('allergens.allergen_name', searchAllergens);

    // Find the container, clear old results, and make it visible
    const resultsContainer = document.getElementById('results-container');
    resultsContainer.innerHTML = ''; 
    resultsContainer.style.display = 'block';

    if (error) {
        console.error("Error fetching data:", error.message || error);
        resultsContainer.innerText = 'Error fetching data.';
    } else {
        // 4. Remove duplicates by ID (in case a dish matches multiple allergens in the search)
        const uniqueDishesMap = new Map();
        (data || []).forEach(dish => {
            if (!uniqueDishesMap.has(<unsafe_url>dish.id</unsafe_url>)) {
                uniqueDishesMap.set(<unsafe_url>dish.id</unsafe_url>, dish);
            }
        });
        const unsafeDishes = Array.from(uniqueDishesMap.values());
        
        if (unsafeDishes.length === 0) {
            resultsContainer.innerText = `No unsafe items found for ${buttonText}.`;
        } else {
            // Create a title
            const title = document.createElement('h5');
            title.innerText = `Cross off or modify the following items on the menu for ${buttonText}:`;
            title.style.marginBottom = '15px';
            resultsContainer.appendChild(title);

            // Group dishes by Menu_Section
            const groupedDishes = {};
            unsafeDishes.forEach(dish => {
                const section = dish.Menu_Section || 'Other';
                if (!groupedDishes[section]) {
                    groupedDishes[section] = [];
                }
                groupedDishes[section].push(dish);
            });

            // Define the exact display order for sections
            const sectionOrder = ['Charcuterie & Cheese', 'Tapas', 'Salads', 'Large Plates', 'Desserts', 'Drinks', 'Other'];

            // Render each section
            sectionOrder.forEach(section => {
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
                        
                        const label = document.createElement('label');
                        label.style.cursor = 'pointer';
                        
                        const checkbox = document.createElement('input');
                        checkbox.type = 'checkbox';
                        checkbox.style.marginRight = '10px';
                        
                        const textSpan = document.createElement('span');
                        textSpan.innerText = dish.dish_name;
                        
                        checkbox.addEventListener('change', function() {
                            if (this.checked) {
                                textSpan.style.textDecoration = 'line-through';
                            } else {
                                textSpan.style.textDecoration = 'none';
                            }
                        });
                        
                        label.appendChild(checkbox);
                        label.appendChild(textSpan);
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

// 5. Attach the listener to your buttons
const buttons = document.querySelectorAll('.allergy-btn');
buttons.forEach(button => {
    button.addEventListener('click', handleAllergyClick);
});

document.getElementById('year').textContent = new Date().getFullYear();