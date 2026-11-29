import { initializeApp } from "https://www.gstatic.com/firebasejs/10.0.0/firebase-app.js";
import { getDatabase, ref, set, get } from "https://www.gstatic.com/firebasejs/10.0.0/firebase-database.js";
// NEW: Dinagdag ko yung sendPasswordResetEmail dito
import { getAuth, signInWithEmailAndPassword, createUserWithEmailAndPassword, sendPasswordResetEmail, signOut } from "https://www.gstatic.com/firebasejs/10.0.0/firebase-auth.js";

const firebaseConfig = {
  apiKey: "AIzaSyDLmqSPPxLQoBUx-pdqfWnUOA9vUMi4AnU",
  authDomain: "flamesense-efd93.firebaseapp.com",
  databaseURL: "https://flamesense-efd93-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "flamesense-efd93",
  storageBucket: "flamesense-efd93.firebasestorage.app",
  messagingSenderId: "152940414451",
  appId: "1:152940414451:web:11d7236023ad06dbbdfe86",
  measurementId: "G-R2XPY6TML7"
};

const app = initializeApp(firebaseConfig);
const db = getDatabase(app);
const auth = getAuth(app);

const sectionLogin = document.getElementById('section-login');
const sectionSignup1 = document.getElementById('section-signup-1');
const sectionSetup2 = document.getElementById('section-setup-2');
const sectionForgot = document.getElementById('section-forgot-password'); 
const errorMsgArea = document.getElementById('auth-error-message');

let tempUsername = ""; 

function showSection(sectionToShow) {
    if (sectionLogin) sectionLogin.classList.remove('active');
    if (sectionSignup1) sectionSignup1.classList.remove('active');
    if (sectionSetup2) sectionSetup2.classList.remove('active');
    if (sectionForgot) sectionForgot.classList.remove('active'); 
    if (errorMsgArea) errorMsgArea.style.display = 'none';
    
    if (sectionToShow) sectionToShow.classList.add('active');

    const mainWrapper = document.getElementById('main-auth-box');
    if (mainWrapper) {
        if (sectionToShow === sectionSetup2) {
            mainWrapper.classList.add('expanded');
        } else {
            mainWrapper.classList.remove('expanded');
        }
    }
}

function showError(message) {
    if (errorMsgArea) {
        errorMsgArea.innerText = message;
        errorMsgArea.style.display = 'block';
    }
}

const btnGoToSignup = document.getElementById('switch-to-signup');
const btnGoToLogin = document.getElementById('switch-to-login');
const btnGoToForgot = document.getElementById('switch-to-forgot'); 
const btnGoToLoginFromForgot = document.getElementById('switch-to-login-from-forgot'); 

if (btnGoToSignup) btnGoToSignup.addEventListener('click', (e) => { e.preventDefault(); showSection(sectionSignup1); });
if (btnGoToLogin) btnGoToLogin.addEventListener('click', (e) => { e.preventDefault(); showSection(sectionLogin); });
if (btnGoToForgot) btnGoToForgot.addEventListener('click', (e) => { e.preventDefault(); showSection(sectionForgot); }); 
if (btnGoToLoginFromForgot) btnGoToLoginFromForgot.addEventListener('click', (e) => { e.preventDefault(); showSection(sectionLogin); }); 

// --- 1. LOGIN LOGIC ---
const loginForm = document.getElementById('login-form');
if (loginForm) {
    loginForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const email = document.getElementById('login-email').value;
        const password = document.getElementById('login-password').value;
        const btnSubmit = document.getElementById('btn-login-submit');

        btnSubmit.disabled = true;
        btnSubmit.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Logging in...`;
        if(errorMsgArea) errorMsgArea.style.display = 'none';

        
        signInWithEmailAndPassword(auth, email, password)
            .then((userCredential) => { 
                const user = userCredential.user;
                
                get(ref(db, 'users/' + user.uid + '/settings')).then((snapshot) => {
                    if (snapshot.exists()) {
                        const data = snapshot.val();

                        // Blocked account check: admin-suspended accounts cannot proceed
                        // even with correct credentials.
                        if (data.status === 'suspended') {
                            signOut(auth);
                            btnSubmit.disabled = false;
                            btnSubmit.innerHTML = "Log In";
                            showError("This account has been suspended. Please contact the administrator.");
                            return;
                        }

                        if (data.role === 'admin') {
                            window.location.href = 'AdminDashboard.html'; 
                        } else {
                            localStorage.setItem('assigned_device', data.assigned_device || 'flamesense_unit_001');
                            window.location.href = 'Home.html'; 
                        }
                    } else {
                        localStorage.setItem('assigned_device', 'flamesense_unit_001');
                        window.location.href = 'Home.html';
                    }
                }).catch((err) => {
                    console.error("Data fetch error:", err);
                    window.location.href = 'Home.html';
                });
            })
            .catch((error) => {
                btnSubmit.disabled = false;
                btnSubmit.innerHTML = "Log In";
                showError("Error: " + error.message);
            });
    });
}

// --- 2. FORGOT PASSWORD LOGIC ---
const forgotForm = document.getElementById('forgot-password-form');
if (forgotForm) {
    forgotForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const email = document.getElementById('forgot-email').value;
        const btnSubmit = document.getElementById('btn-forgot-submit');

        btnSubmit.disabled = true;
        btnSubmit.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Sending...`;
        if(errorMsgArea) errorMsgArea.style.display = 'none';

        sendPasswordResetEmail(auth, email)
            .then(() => {
                btnSubmit.innerHTML = `<i class="fa-solid fa-check"></i> Check your email!`;

                setTimeout(() => {
                    showSection(sectionLogin);
                    btnSubmit.disabled = false;
                    btnSubmit.innerHTML = "Send Reset Link";
                    document.getElementById('forgot-email').value = "";
                }, 3000);
            })
            .catch((error) => {
                btnSubmit.disabled = false;
                btnSubmit.innerHTML = "Send Reset Link";
                showError("Error: " + error.message);
            });
    });
}

// --- 3. SIGN UP STEP 1 LOGIC ---
const signupForm1 = document.getElementById('signup-form-1');
if (signupForm1) {
    signupForm1.addEventListener('submit', (e) => {
        e.preventDefault();
        tempUsername = document.getElementById('signup-username').value; 
        const email = document.getElementById('signup-email').value;
        const password = document.getElementById('signup-password').value;
        const confirmPassword = document.getElementById('signup-confirm-password').value;
        const btnNext = document.getElementById('btn-signup-next');

        if (password !== confirmPassword) {
            showError("Passwords do not match.");
            return;
        }

        btnNext.disabled = true;
        btnNext.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Creating...`;
        if(errorMsgArea) errorMsgArea.style.display = 'none';

        createUserWithEmailAndPassword(auth, email, password)
            .then(() => {
                btnNext.disabled = false;
                btnNext.innerHTML = "Next Step";
                showSection(sectionSetup2); 
            })
            .catch((error) => {
                btnNext.disabled = false;
                btnNext.innerHTML = "Next Step";
                showError("Error: " + error.message);
            });
    });
}

// --- LOGIC FOR DYNAMIC ADD CONTACT ---
const setupContactsContainer = document.getElementById('setup-contacts-container');
const btnSetupAddContact = document.getElementById('btn-setup-add-contact');
let dynamicContactCount = 1; 

if (btnSetupAddContact && setupContactsContainer) {
    btnSetupAddContact.addEventListener('click', () => {
        if (dynamicContactCount >= 3) {
            alert("Maximum of 3 contacts allowed.");
            return;
        }
        dynamicContactCount++;
        const currentCount = dynamicContactCount;
        
        const rowDiv = document.createElement('div');
        rowDiv.style.display = 'flex';
        rowDiv.style.gap = '10px';
        rowDiv.style.alignItems = 'center';
        rowDiv.style.marginBottom = '15px';
        rowDiv.style.width = '100%';
        
        rowDiv.innerHTML = `
            <div class="input-group" style="flex: 1; margin-bottom: 0;">
                <i class="fa-regular fa-user"></i>
                <input type="text" id="setup-c${currentCount}-name" placeholder="Contact ${currentCount} Name" required style="width: 100%; height: 48px;">
            </div>
            <div class="input-group" style="flex: 1; margin-bottom: 0;">
                <i class="fa-solid fa-phone"></i>
                <input type="tel" id="setup-c${currentCount}-num" class="gsm-input" placeholder="+639xxxxxxxxx" required pattern="^\\+639\\d{9}$" minlength="13" maxlength="13" title="Format strictly required: +639xxxxxxxxx" style="width: 100%; height: 48px;">
            </div>
            <button type="button" class="btn-delete-contact" title="Delete" style="width: 48px; height: 48px; flex-shrink: 0; margin: 0; padding: 0; display: flex; justify-content: center; align-items: center; border-radius: 12px;"><i class="fa-solid fa-trash"></i></button>
        `;
        
        rowDiv.querySelector('.btn-delete-contact').addEventListener('click', () => {
            rowDiv.remove();
            dynamicContactCount--;
        });
        
        setupContactsContainer.appendChild(rowDiv);
    });
}

// --- 4. SETUP ACCOUNT STEP 2 LOGIC ---
const signupForm2 = document.getElementById('signup-form-2');
if (signupForm2) {
    signupForm2.addEventListener('submit', (e) => {
        e.preventDefault();
        
        const fullName = document.getElementById('setup-fullname').value;
        const phone = document.getElementById('setup-phone').value;
        const deviceId = document.getElementById('setup-device-id').value.trim() || "flamesense_unit_001"; 

        const house = document.getElementById('setup-house').value;
        const street = document.getElementById('setup-street').value;
        const brgy = document.getElementById('setup-brgy').value;
        const city = document.getElementById('setup-city').value;
        const prov = document.getElementById('setup-prov').value;

        const bfpName = document.getElementById('setup-bfp-name').value;
        const bfpNum = document.getElementById('setup-bfp-num').value;
        const c1Name = document.getElementById('setup-c1-name').value;
        const c1Num = document.getElementById('setup-c1-num').value;
        
        const btnFinish = document.getElementById('btn-setup-finish');

        const user = auth.currentUser;
        if (!user) { showError("Session error. Please try logging in."); return; }

        btnFinish.disabled = true;
        btnFinish.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Saving Profile...`;
        if(errorMsgArea) errorMsgArea.style.display = 'none';

        set(ref(db, 'users/' + user.uid + '/settings'), {
            role: "user", 
            status: "active",
            assigned_device: deviceId, 
            
            fullname: fullName,
            email: user.email,
            phone: phone,
            house: house,
            street: street,
            brgy: brgy,
            city: city,
            prov: prov,
            full_address: `${house}, ${street}, Brgy. ${brgy}, ${city}, ${prov}`,
            username: tempUsername,
            created_at: Date.now(),
            
            bfp_name: bfpName, bfp_num: bfpNum,
            c1_name: c1Name, c1_num: c1Num
        })
        .then(() => { 
            set(ref(db, 'devices/' + deviceId + '/device_settings'), {
                fullname: fullName, phone: phone, city: city, brgy: brgy,
                bfp_num: bfpNum, c1_name: c1Name, c1_num: c1Num
            });
            localStorage.setItem('assigned_device', deviceId);
            window.location.href = 'Home.html'; 
        })
        .catch((error) => {
            btnFinish.disabled = false;
            btnFinish.innerHTML = "Complete Setup";
            showError("Database Error: " + error.message);
        });
    });
}