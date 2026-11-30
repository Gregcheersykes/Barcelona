const supabaseUrl = 'https://xhxdtnkphgzyfxobybfu.supabase.co';
const supabaseKey = 'sb_publishable_RiNMmiLoRH0SFHO-u1i_FQ_JAkGdtQL';
const supabaseClient = supabase.createClient(supabaseUrl, supabaseKey);

document.addEventListener("DOMContentLoaded", async () => {
    const { data: { user } } = await supabaseClient.auth.getUser();

    // Not signed in: go to login
    if (!user) {
        window.location.href = 'login.html';
        return;
    }

    const email = (user.email || '').toLowerCase();
    const isContractor = email === 'gregdanielsykes@gmail.com';
    const isEmployee = email.endsWith('@barcelonawinebar.com');

    // Signed in with the wrong account: sign out and go to login
    if (!isContractor && !isEmployee) {
        await supabaseClient.auth.signOut();
        alert("Access Denied.");
        window.location.href = 'login.html';
        return;
    }

    // Authorized: show the page
    document.body.style.display = 'flex';

    // ---------- Shared elements and state ----------
    const dishInput = document.getElementById('dish-name-input');
    const categorySelect = document.getElementById('category-select');
    const suggestionsContainer = document.getElementById('suggestions-list');
    const saveBtn = document.getElementById('save-dish-btn');
    const cancelBtn = document.getElementById('cancel-edit-btn');
    const formTitle = document.getElementById('form-title');

    let allDishes = [];
    let editingDishId = null; // null = Add mode, otherwise the id of the dish being edited

    // Escape text before putting it into innerHTML
    function escapeHtml(str) {
        return String(str ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    // ---------- Allergen checkboxes (each with an optional comment box) ----------
    async function loadAllergens() {
        const response = await supabaseClient
            .from('allergens')
            .select('id, allergen_name');

        const allergens = response.data;
        const error = response.error;

        if (error) {
            console.error("Error fetching allergens:", error);
            return;
        }

        const container = document.getElementById('allergen-checkboxes');

        const allergenEmojis = {
            "Sesame": "🌱", "Egg": "🥚", "Soy": "🫘", "Tree Nut": "🌰",
            "Shellfish": "🦐", "Seafood": "🐟", "Gluten": "🌾", "Dairy": "🥛", "Nightshade": "🍅",
            "Allium": "🧄", "Meat": "🥩", "Honey": "🍯",
        };

        for (let i = 0; i < allergens.length; i++) {
            const item = allergens[i];
            const emoji = allergenEmojis[item.allergen_name] || "🍽️";

            const div = document.createElement('div');
            div.className = 'col-6 col-md-2 mb-2';

            // The comment box stays hidden until its allergen is checked
            div.innerHTML = `
                <div class="d-flex align-items-center gap-1">
                    <input class="form-check-input allergen-cb" type="checkbox" value="${item.id}" id="allergen-${item.id}">
                    <span style="margin-right: 5px;">${emoji}</span>
                    <label class="form-check-label text-dark" for="allergen-${item.id}">${escapeHtml(item.allergen_name)}</label>
                </div>
                <input type="text" class="form-control form-control-sm mt-1 allergen-comment"
                       id="comment-${item.id}" placeholder="Modification Comment" maxlength="120"
                       style="display: none; max-width: 260px;">
            `;

            const cb = div.querySelector('.allergen-cb');
            const commentInput = div.querySelector('.allergen-comment');

            cb.addEventListener('change', () => {
                commentInput.style.display = cb.checked ? '' : 'none';
                if (!cb.checked) commentInput.value = '';
                else commentInput.focus();
            });

            container.appendChild(div);
        }
    }

    // Read the form: [{ id, comment }] for every checked allergen
    function getSelectedAllergens() {
        return Array.from(document.querySelectorAll('#allergen-checkboxes .allergen-cb:checked'))
            .map(cb => ({
                id: cb.value,
                comment: document.getElementById(`comment-${cb.value}`).value.trim()
            }));
    }

    // Fill the form from a dish's dish_allergens rows (pass [] to clear everything)
    function setSelectedAllergens(links) {
        const byId = new Map(links.map(l => [String(l.allergen_id), l.comment || '']));

        document.querySelectorAll('#allergen-checkboxes .allergen-cb').forEach(cb => {
            const checked = byId.has(cb.value);
            const commentInput = document.getElementById(`comment-${cb.value}`);

            cb.checked = checked;
            commentInput.value = checked ? byId.get(cb.value) : '';
            commentInput.style.display = checked ? '' : 'none';
        });
    }

    // ---------- Dish table ----------
    // Load dishes along with their allergen links (including any comments)
    async function loadDishes() {
        const { data: dishes, error } = await supabaseClient
            .from('dishes')
            .select('id, dish_name, menu_section, dish_allergens (allergen_id, comment, allergens (id, allergen_name))')
            .order('dish_name', { ascending: true });

        if (error) {
            console.error("Error fetching dishes:", error);
            return;
        }

        allDishes = dishes;

        const container = document.getElementById('dish-list');
        container.innerHTML = '';

        for (let i = 0; i < dishes.length; i++) {
            const dish = dishes[i];
            const tr = document.createElement('tr');
            tr.dataset.id = dish.id;

            const links = (dish.dish_allergens || []).filter(l => l.allergens);

            const allergenText = links.length > 0
                ? links.map(l => {
                    const name = escapeHtml(l.allergens.allergen_name);
                    return l.comment
                        ? `${name}* <em>(${escapeHtml(l.comment)})</em>`
                        : name;
                }).join(', ')
                : 'None';

            tr.innerHTML = `
                <td>${escapeHtml(dish.dish_name)}</td>
                <td>${allergenText}</td>
                <td>
                    <div style="display: flex; flex-direction: column;">
                        <button class="btn btn-sm edit-dish-btn" style="background-color: #0d6efd; color: white; margin-bottom: 6px !important;">Edit</button>
                        <button class="btn btn-sm delete-dish-btn" style="background-color: #dc3545; color: white;">Delete</button>
                    </div>
                </td>
            `;

            tr.querySelector('.edit-dish-btn').onclick = () => startEdit(dish);
            tr.querySelector('.delete-dish-btn').onclick = () => deleteDish(dish.id, dish.dish_name);

            container.appendChild(tr);
        }
    }

    // Delete a dish after the user confirms
    async function deleteDish(id, name) {
        if (!confirm(`Delete "${name}"?`)) return;

        // .select() returns the deleted rows, so we can tell if a policy silently blocked it
        const { data, error } = await supabaseClient
            .from('dishes')
            .delete()
            .eq('id', id)
            .select();

        if (error) {
            console.error('Error deleting dish:', error);
            alert('Could not delete the dish: ' + error.message);
            return;
        }

        if (!data || data.length === 0) {
            alert('Nothing was deleted. Check the DELETE policy on the dishes table.');
            return;
        }

        // If the dish being edited was just deleted, leave edit mode
        if (editingDishId === id) resetForm();

        await loadDishes();
    }

    // ---------- Live search suggestions ----------
    dishInput.addEventListener('input', function () {
        const query = dishInput.value.toLowerCase().trim();
        suggestionsContainer.innerHTML = '';
        if (query.length === 0) return;

        const matches = allDishes.filter(dish => dish.dish_name.toLowerCase().includes(query));

        matches.forEach(match => {
            const item = document.createElement('button');
            item.className = 'list-group-item list-group-item-action';
            item.innerText = match.dish_name;

            item.onclick = function () {
                startEdit(match); // Enters edit mode with the selected dish
            };
            suggestionsContainer.appendChild(item);
        });
    });

    // ---------- Edit mode ----------
    // Put a dish into the form and switch to edit mode
    function startEdit(dish) {
        editingDishId = dish.id;
        dishInput.value = dish.dish_name;
        categorySelect.value = dish.menu_section || '';
        suggestionsContainer.innerHTML = '';

        setSelectedAllergens((dish.dish_allergens || []).filter(l => l.allergens));

        formTitle.textContent = 'Edit Item';
        saveBtn.textContent = 'Update';
        cancelBtn.style.display = '';

        formTitle.scrollIntoView({ behavior: 'instant', block: 'start' });
        dishInput.focus({ preventScroll: true });
    }

    // Back to "Add" mode with a clean form
    function resetForm() {
        editingDishId = null;
        dishInput.value = '';
        categorySelect.value = '';
        suggestionsContainer.innerHTML = '';
        setSelectedAllergens([]);
        formTitle.textContent = 'Add New Item';
        saveBtn.textContent = 'Add Item';
        cancelBtn.style.display = 'none';
    }

    // Scroll to a row (found by id, so duplicate names can't confuse it) and flash it
    function highlightRow(id) {
        const row = document.querySelector(`#dish-list tr[data-id="${id}"]`);
        if (!row) return;
        row.scrollIntoView({ behavior: 'smooth', block: 'center' });

        row.classList.add('row-flash');
        setTimeout(() => row.classList.remove('row-flash'), 2000);
    }

    // ---------- Save logic ----------
    // Insert a new dish + its allergen links. `selected` is [{ id, comment }].
    // Returns the new id, or null on failure.
    async function addDish(name, category, selected) {
        const { data: newDish, error: dishError } = await supabaseClient
            .from('dishes')
            .insert({ dish_name: name, menu_section: category })
            .select()
            .single();

        if (dishError) {
            console.error('Error adding dish:', dishError);
            alert('Could not add the dish: ' + dishError.message);
            return null;
        }

        if (selected.length > 0) {
            const links = selected.map(s => ({
                dish_id: newDish.id,
                allergen_id: s.id,
                comment: s.comment || null
            }));

            const { error: linkError } = await supabaseClient.from('dish_allergens').insert(links);

            if (linkError) {
                console.error('Error linking allergens:', linkError);
                await supabaseClient.from('dishes').delete().eq('id', newDish.id); // roll back
                alert('Could not save the allergens: ' + linkError.message);
                return null;
            }
        }
        return newDish.id;
    }

    // Update the dish, then add / remove / edit only the allergen links that changed.
    // `selected` is [{ id, comment }]. Returns the dish id, or null on failure.
    async function updateDish(id, name, category, selected) {
        const { data, error } = await supabaseClient
            .from('dishes')
            .update({ dish_name: name, menu_section: category })
            .eq('id', id)
            .select();

        if (error) {
            console.error('Error updating dish:', error);
            alert('Could not update the dish: ' + error.message);
            return null;
        }
        if (!data || data.length === 0) {
            alert('Nothing was updated. Check the UPDATE policy on the dishes table.');
            return null;
        }

        const current = allDishes.find(d => d.id === id);
        const oldMap = new Map(
            (current.dish_allergens || []).map(l => [String(l.allergen_id), (l.comment || '').trim()])
        );
        const newIds = selected.map(s => s.id);

        const toAdd = selected.filter(s => !oldMap.has(s.id));
        const toRemove = [...oldMap.keys()].filter(x => !newIds.includes(x));
        const toUpdate = selected.filter(s => oldMap.has(s.id) && oldMap.get(s.id) !== s.comment);

        if (toRemove.length > 0) {
            const { data: removed, error: delError } = await supabaseClient
                .from('dish_allergens')
                .delete()
                .eq('dish_id', id)
                .in('allergen_id', toRemove)
                .select();

            if (delError || !removed || removed.length !== toRemove.length) {
                console.error('Error removing allergens:', delError);
                alert('Could not remove some allergens. Check the DELETE policy on dish_allergens.');
                return null;
            }
        }

        if (toAdd.length > 0) {
            const links = toAdd.map(s => ({
                dish_id: id,
                allergen_id: s.id,
                comment: s.comment || null
            }));
            const { error: addError } = await supabaseClient.from('dish_allergens').insert(links);

            if (addError) {
                console.error('Error adding allergens:', addError);
                alert('Could not add some allergens: ' + addError.message);
                return null;
            }
        }

        // Comment changes on allergens that were already linked
        for (const s of toUpdate) {
            const { data: updated, error: updError } = await supabaseClient
                .from('dish_allergens')
                .update({ comment: s.comment || null })
                .eq('dish_id', id)
                .eq('allergen_id', s.id)
                .select();

            if (updError || !updated || updated.length === 0) {
                console.error('Error updating comment:', updError);
                alert('Could not save a comment. Check the UPDATE policy on dish_allergens.');
                return null;
            }
        }

        return id;
    }

    saveBtn.addEventListener('click', async function () {
        const dishName = dishInput.value.trim();
        if (!dishName) {
            alert('Please enter a dish name.');
            return;
        }

        const category = categorySelect.value;
        if (!category) {
            alert('Please select a category.');
            categorySelect.focus();
            return;
        }

        const selected = getSelectedAllergens();

        saveBtn.disabled = true; // prevent double-clicks

        const savedId = editingDishId
            ? await updateDish(editingDishId, dishName, category, selected)
            : await addDish(dishName, category, selected);

        saveBtn.disabled = false;
        if (!savedId) return; // error already shown; keep the form as the user left it

        resetForm();
        await loadDishes();
        highlightRow(savedId);
    });

    cancelBtn.addEventListener('click', resetForm);

    document.getElementById('logout-btn').addEventListener('click', async () => {
        await supabaseClient.auth.signOut();
        window.location.href = 'login.html';
    });

    // ---------- Initial load ----------
    loadDishes();
    loadAllergens();
});
