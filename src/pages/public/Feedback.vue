<script setup>
import { ref, computed, nextTick } from 'vue';
import PublicLayout from '../../layouts/PublicLayout.vue';
import { submitPublicFeedback } from '../../services/api.js';
import { validateEmail, normalizeEmail } from '../../utils/validation.js';
import '../../assets/css/public/feedback.css';

const form = ref({
    name: '',
    email: '',
    subject: '',
    message: '',
    website: '',
});

const isSubmitting = ref(false);
// animationStage: 'idle' | 'folding' | 'flying' | 'inserting' | 'sealed'
const animationStage = ref('idle');
const flyVector = ref({ x: -320, y: -40 });
const submittedSubjectPreview = ref('');
const formCardRef = ref(null);
const successCardRef = ref(null);
const envelopeArtRef = ref(null);
const nameInputRef = ref(null);
const emailInputRef = ref(null);
const subjectInputRef = ref(null);
const messageInputRef = ref(null);

const successMessage = ref('');
const errorMessage = ref('');
const nameError = ref('');
const emailError = ref('');
const subjectError = ref('');
const messageError = ref('');
const shakeFields = ref({
    name: false,
    email: false,
    subject: false,
    message: false,
});
let shakeTimer = null;

function triggerFieldShake(fields) {
    shakeFields.value = { name: false, email: false, subject: false, message: false };
    if (shakeTimer) {
        clearTimeout(shakeTimer);
    }
    requestAnimationFrame(() => {
        const next = { name: false, email: false, subject: false, message: false };
        fields.forEach((f) => {
            if (f in next) next[f] = true;
        });
        shakeFields.value = next;
        shakeTimer = setTimeout(() => {
            shakeFields.value = { name: false, email: false, subject: false, message: false };
        }, 460);
    });
}

function focusFirstInvalidField(invalidFields) {
    const refMap = {
        name: nameInputRef,
        email: emailInputRef,
        subject: subjectInputRef,
        message: messageInputRef,
    };
    const firstKey = invalidFields.find((f) => refMap[f]?.value);
    if (firstKey && refMap[firstKey]?.value) {
        const el = refMap[firstKey].value;
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.focus({ preventScroll: true });
    }
}

const messageCount = computed(() => {
    return form.value.message ? form.value.message.length : 0;
});

function validateEmailField() {
    const err = validateEmail(form.value.email, { required: false, maxLength: 150 });
    emailError.value = err;
    return !err;
}

function onEmailInput() {
    if (emailError.value) {
        validateEmailField();
    }
}

function onSubjectInput() {
    if (subjectError.value && form.value.subject.trim()) {
        subjectError.value = '';
    }
}

function onMessageInput() {
    if (messageError.value && form.value.message.trim()) {
        messageError.value = '';
    }
}

function resetForm() {
    form.value.name = '';
    form.value.email = '';
    form.value.subject = '';
    form.value.message = '';
    form.value.website = '';
    animationStage.value = 'idle';
    submittedSubjectPreview.value = '';
    successMessage.value = '';
    errorMessage.value = '';
    nameError.value = '';
    emailError.value = '';
    subjectError.value = '';
    messageError.value = '';
    shakeFields.value = { name: false, email: false, subject: false, message: false };
}

function measureEnvelopeFlightVector() {
    if (!formCardRef.value || !envelopeArtRef.value) {
        return { x: -320, y: -30 };
    }
    const cardRect = formCardRef.value.getBoundingClientRect();
    const envRect = envelopeArtRef.value.getBoundingClientRect();
    const cardCenterX = cardRect.left + cardRect.width / 2;
    const cardCenterY = cardRect.top + cardRect.height / 2;
    const targetX = envRect.left + envRect.width / 2;
    // Hover slightly above the envelope pocket mouth before sliding inside
    const targetY = envRect.top + 8;
    return {
        x: Math.round(targetX - cardCenterX),
        y: Math.round(targetY - cardCenterY),
    };
}

async function runPaperIntoEnvelopeSequence() {
    const prefersReduced = typeof window !== 'undefined'
        && window.matchMedia
        && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
        animationStage.value = 'sealed';
        return;
    }

    submittedSubjectPreview.value = form.value.subject.trim() || 'Reader Feedback';
    flyVector.value = measureEnvelopeFlightVector();

    // On mobile (or whenever the envelope is scrolled out of view), smoothly scroll
    // up to the envelope so the user sees the letter fold, fly in, insert, and seal.
    let scrolledToEnvelope = false;
    if (envelopeArtRef.value && typeof window !== 'undefined') {
        const envRect = envelopeArtRef.value.getBoundingClientRect();
        const isOutOfView = envRect.top < 72 || envRect.bottom > window.innerHeight - 24;
        if (window.innerWidth <= 850 || isOutOfView) {
            envelopeArtRef.value.scrollIntoView({ behavior: 'smooth', block: 'center' });
            scrolledToEnvelope = true;
        }
    }

    // 1. Fold the card into a compact letter sheet
    animationStage.value = 'folding';
    await new Promise((resolve) => setTimeout(resolve, scrolledToEnvelope ? 540 : 480));

    // Re-measure right before flight after smooth scroll & layout settle
    flyVector.value = measureEnvelopeFlightVector();

    // 2. Open the envelope flap and glide the folded letter to the envelope mouth
    animationStage.value = 'flying';
    await new Promise((resolve) => setTimeout(resolve, 540));

    // 3. Slide the letter packet down behind the front envelope pocket
    animationStage.value = 'inserting';
    await new Promise((resolve) => setTimeout(resolve, 480));

    // 4. Close the flap and press the wax seal (pause briefly when scrolled so seal is visible)
    animationStage.value = 'sealed';
    if (scrolledToEnvelope) {
        await new Promise((resolve) => setTimeout(resolve, 420));
    }
}

async function handleSubmit() {
    errorMessage.value = '';
    nameError.value = '';
    subjectError.value = '';
    messageError.value = '';

    const invalidFields = [];

    if (!validateEmailField()) {
        invalidFields.push('email');
    }

    if (!form.value.subject.trim()) {
        subjectError.value = 'Please enter a subject for your feedback.';
        invalidFields.push('subject');
    }

    if (!form.value.message.trim()) {
        messageError.value = 'Please enter your message before submitting.';
        invalidFields.push('message');
    }

    if (invalidFields.length > 0) {
        triggerFieldShake(invalidFields);
        focusFirstInvalidField(invalidFields);
        return;
    }

    isSubmitting.value = true;
    errorMessage.value = '';
    successMessage.value = '';

    try {
        const cleanedEmail = form.value.email.trim() ? normalizeEmail(form.value.email) : null;
        const payload = {
            name: form.value.name.trim() || null,
            email: cleanedEmail,
            subject: form.value.subject.trim(),
            message: form.value.message.trim(),
            category: 'editorial',
            website: form.value.website,
        };
        const res = await submitPublicFeedback(payload);
        const msg = res?.message || 'Thank you for sharing your thoughts with the editorial board. Your message has been safely logged in the publication inbox.';

        await runPaperIntoEnvelopeSequence();

        successMessage.value = msg;
        form.value.name = '';
        form.value.email = '';
        form.value.subject = '';
        form.value.message = '';
        nameError.value = '';
        emailError.value = '';
        subjectError.value = '';
        messageError.value = '';

        await nextTick();
        const target = successCardRef.value || formCardRef.value;
        if (target) {
            target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    } catch (err) {
        animationStage.value = 'idle';
        console.error('Failed to submit feedback:', err);
        const errData = err.response?.data;
        const serverInvalidFields = [];

        if (errData?.errors?.name) {
            nameError.value = Array.isArray(errData.errors.name) ? errData.errors.name[0] : errData.errors.name;
            serverInvalidFields.push('name');
        }
        if (errData?.errors?.email) {
            emailError.value = Array.isArray(errData.errors.email) ? errData.errors.email[0] : errData.errors.email;
            serverInvalidFields.push('email');
        }
        if (errData?.errors?.subject) {
            subjectError.value = Array.isArray(errData.errors.subject) ? errData.errors.subject[0] : errData.errors.subject;
            serverInvalidFields.push('subject');
        }
        if (errData?.errors?.message) {
            messageError.value = Array.isArray(errData.errors.message) ? errData.errors.message[0] : errData.errors.message;
            serverInvalidFields.push('message');
        }

        if (serverInvalidFields.length > 0) {
            triggerFieldShake(serverInvalidFields);
            focusFirstInvalidField(serverInvalidFields);
        } else if (errData?.errors) {
            errorMessage.value = Object.values(errData.errors).flat().join(' ');
        } else {
            errorMessage.value = errData?.message || 'Failed to submit feedback. Please try again.';
        }
    } finally {
        isSubmitting.value = false;
    }
}
</script>

<template>
    <PublicLayout>
        <main class="feedback-page page-shell" data-page="feedback">
            <section class="feedback-main-grid" aria-labelledby="feedback-title">
                <!-- Intro Column -->
                <div class="feedback-intro-copy">
                    <div>
                        <p class="feedback-eyebrow">THE LENS PUBLICATION</p>
                        <h1 id="feedback-title">Feedback to the Editor</h1>
                        <p class="feedback-intro-lead">
                            Have a suggestion, correction, or thought about our coverage? Send us a note—we value reader feedback.
                        </p>
                        <div class="feedback-intro-rule" aria-hidden="true"><span></span></div>
                    </div>

                    <!-- Animated Envelope Scene -->
                    <div
                        class="feedback-envelope-scene"
                        :class="{
                            'is-opening': animationStage === 'folding' || animationStage === 'flying',
                            'is-inserting': animationStage === 'inserting',
                            'is-delivered': animationStage === 'sealed',
                        }"
                        aria-hidden="true"
                    >
                        <span class="feedback-envelope-spark feedback-envelope-spark-one">✦</span>
                        <span class="feedback-envelope-spark feedback-envelope-spark-two">✧</span>
                        <span class="feedback-envelope-spark feedback-envelope-spark-three">✦</span>
                        <div ref="envelopeArtRef" class="feedback-envelope-art">
                            <div class="feedback-envelope-letter">
                                <span></span><span></span><span></span>
                                <i class="fa-regular fa-heart"></i>
                            </div>
                            <div class="feedback-envelope-back"></div>
                            <div class="feedback-envelope-flap"></div>
                            <div class="feedback-envelope-front"></div>
                            <span class="feedback-envelope-seal"><i class="fa-regular fa-envelope"></i></span>
                        </div>
                    </div>

                    <p class="feedback-small-note">
                        <i class="fa-regular" aria-hidden="true"></i>
                        <span>Your feedback helps us keep campus journalism open, thoughtful, and accountable.</span>
                    </p>
                </div>

                <!-- Form Card Column -->
                <div
                    ref="formCardRef"
                    class="feedback-form-card"
                    :class="[
                        animationStage !== 'idle' && animationStage !== 'sealed' ? 'is-animating-out' : '',
                        'stage-' + animationStage
                    ]"
                    :style="{ '--fly-x': flyVector.x + 'px', '--fly-y': flyVector.y + 'px' }"
                >
                    <!-- Physical Tri-Fold Letter Sheet Overlay -->
                    <div
                        v-if="animationStage === 'folding' || animationStage === 'flying'"
                        class="feedback-paper-packet"
                        :class="'packet-' + animationStage"
                        aria-hidden="true"
                    >
                        <div class="paper-sheet-panel paper-sheet-top">
                            <div class="paper-sheet-fold-crease"></div>
                        </div>
                        <div class="paper-sheet-panel paper-sheet-center">
                            <span class="paper-stamp">THE LENS</span>
                            <p class="paper-subject-line">{{ submittedSubjectPreview }}</p>
                            <div class="paper-lines">
                                <span></span><span></span><span></span>
                            </div>
                        </div>
                        <div class="paper-sheet-panel paper-sheet-bottom">
                            <div class="paper-sheet-fold-crease"></div>
                        </div>
                    </div>

                    <!-- Success State -->
                    <div v-if="successMessage" ref="successCardRef" class="feedback-success" role="alert">
                        <span class="feedback-success-icon"><i class="fa-solid fa-check"></i></span>
                        <p class="feedback-success-eyebrow">MESSAGE SENT</p>
                        <h2>Your feedback has been received!</h2>
                        <p class="feedback-success-copy">
                            {{ successMessage }}
                        </p>
                        <button type="button" class="feedback-new-message" @click="resetForm">
                            Send another message
                        </button>
                    </div>

                    <!-- Feedback Form -->
                    <form v-else id="editor-feedback-form" class="editor-feedback-form" @submit.prevent="handleSubmit" novalidate>
                        <!-- Anti-spam honeypot field (hidden off-screen from human readers) -->
                        <div style="position: absolute; left: -9999px; width: 1px; height: 1px; overflow: hidden;" aria-hidden="true">
                            <label for="feedback-website">Website</label>
                            <input
                                id="feedback-website"
                                v-model="form.website"
                                type="text"
                                name="website"
                                tabindex="-1"
                                autocomplete="off"
                            >
                        </div>
                        <div class="feedback-form-heading">
                            <span class="feedback-form-icon">
                                <i class="fa-regular fa-paper-plane" aria-hidden="true"></i>
                            </span>
                            <div>
                                <h2>Send your message</h2>
                                <p>Fields marked with an asterisk (<span class="required-indicator">*</span>) are required.</p>
                            </div>
                        </div>

                        <!-- Error Alert -->
                        <div v-if="errorMessage" class="feedback-field-error mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 flex items-center gap-2">
                            <i class="fa-solid fa-circle-exclamation text-rose-600"></i>
                            <span>{{ errorMessage }}</span>
                        </div>

                        <div class="feedback-field" :class="{ 'is-shaking': shakeFields.name }">
                            <label for="feedback-name">
                                Name <span>(optional)</span>
                            </label>
                            <input
                                ref="nameInputRef"
                                type="text"
                                id="feedback-name"
                                v-model="form.name"
                                @input="nameError = ''"
                                :class="{ 'is-invalid': !!nameError }"
                                :aria-invalid="!!nameError"
                                maxlength="80"
                                autocomplete="name"
                                placeholder="Your name or pseudonym"
                            >
                            <p v-if="nameError" class="feedback-field-error" role="alert">
                                <i class="fa-solid fa-circle-exclamation" aria-hidden="true"></i>
                                <span>{{ nameError }}</span>
                            </p>
                        </div>

                        <div class="feedback-field" :class="{ 'is-shaking': shakeFields.email }">
                            <label for="feedback-email">
                                Email <span>(optional)</span>
                            </label>
                            <input
                                ref="emailInputRef"
                                type="email"
                                id="feedback-email"
                                v-model="form.email"
                                @input="onEmailInput"
                                @blur="validateEmailField"
                                :class="{ 'is-invalid': !!emailError }"
                                :aria-invalid="!!emailError"
                                maxlength="150"
                                autocomplete="email"
                                placeholder="you@example.com"
                            >
                            <p v-if="emailError" class="feedback-field-error" role="alert">
                                <i class="fa-solid fa-circle-exclamation" aria-hidden="true"></i>
                                <span>{{ emailError }}</span>
                            </p>
                        </div>

                        <div class="feedback-field" :class="{ 'is-shaking': shakeFields.subject }">
                            <label for="feedback-subject">
                                Subject <span class="required-indicator">*</span>
                            </label>
                            <input
                                ref="subjectInputRef"
                                type="text"
                                id="feedback-subject"
                                v-model="form.subject"
                                @input="onSubjectInput"
                                :class="{ 'is-invalid': !!subjectError }"
                                :aria-invalid="!!subjectError"
                                maxlength="120"
                                required
                                placeholder="What is your feedback about?"
                            >
                            <p v-if="subjectError" class="feedback-field-error" role="alert">
                                <i class="fa-solid fa-circle-exclamation" aria-hidden="true"></i>
                                <span>{{ subjectError }}</span>
                            </p>
                        </div>

                        <div class="feedback-field" :class="{ 'is-shaking': shakeFields.message }">
                            <div class="feedback-message-label-row">
                                <label for="feedback-message">
                                    Message <span class="required-indicator">*</span>
                                </label>
                                <span id="feedback-message-count" class="feedback-character-count">
                                    {{ messageCount }} / 3000
                                </span>
                            </div>
                            <textarea
                                ref="messageInputRef"
                                id="feedback-message"
                                v-model="form.message"
                                @input="onMessageInput"
                                :class="{ 'is-invalid': !!messageError }"
                                :aria-invalid="!!messageError"
                                rows="6"
                                maxlength="3000"
                                required
                                placeholder="Write your feedback, tips, questions, or concerns here…"
                            ></textarea>
                            <p v-if="messageError" class="feedback-field-error" role="alert">
                                <i class="fa-solid fa-circle-exclamation" aria-hidden="true"></i>
                                <span>{{ messageError }}</span>
                            </p>
                        </div>

                        <button
                            type="submit"
                            :disabled="isSubmitting"
                            class="feedback-submit-button"
                        >
                            <span>{{ isSubmitting ? 'Sending…' : 'Submit feedback' }}</span>
                            <i class="fa-solid fa-arrow-right" aria-hidden="true"></i>
                        </button>

                        <p class="feedback-privacy-note">
                            <i class="fa-solid fa-lock" aria-hidden="true"></i>
                            <span>Please avoid including sensitive personal credentials.</span>
                        </p>
                    </form>
                </div>
            </section>

            <!-- Direct Contact Methods -->
            <section class="feedback-contact-section" aria-labelledby="feedback-contact-title">
                <div class="feedback-contact-intro">
                    <p class="feedback-eyebrow">DIRECT CONTACT</p>
                    <h2 id="feedback-contact-title">
                        Reach The Lens directly.
                    </h2>
                    <p>You can connect with our publication through our official social media accounts or send us an email.</p>
                </div>
                <div class="feedback-contact-methods">
                    <a class="feedback-contact-link" href="https://www.instagram.com/thelenspupbc?jplx=cm84cmxwMTlqaXNo" target="_blank" rel="noopener noreferrer">
                        <span class="feedback-contact-icon">
                            <i class="fa-brands fa-instagram" aria-hidden="true"></i>
                        </span>
                        <span>
                            <small>INSTAGRAM</small>
                            <strong>@thelenspupbc</strong>
                        </span>
                        <i class="fa-solid fa-arrow-up-right-from-square feedback-contact-arrow" aria-hidden="true"></i>
                    </a>
                    <a class="feedback-contact-link" href="https://www.facebook.com/profile.php?id=61560889387183" target="_blank" rel="noopener noreferrer">
                        <span class="feedback-contact-icon">
                            <i class="fa-brands fa-facebook-f" aria-hidden="true"></i>
                        </span>
                        <span>
                            <small>FACEBOOK</small>
                            <strong>The Lens Publication</strong>
                        </span>
                        <i class="fa-solid fa-arrow-up-right-from-square feedback-contact-arrow" aria-hidden="true"></i>
                    </a>
                    <a class="feedback-contact-link" href="mailto:thelenspublicationpupbc@gmail.com">
                        <span class="feedback-contact-icon">
                            <i class="fa-regular fa-envelope" aria-hidden="true"></i>
                        </span>
                        <span>
                            <small>EMAIL</small>
                            <strong>thelenspublicationpupbc@gmail.com</strong>
                        </span>
                        <i class="fa-solid fa-arrow-up-right-from-square feedback-contact-arrow" aria-hidden="true"></i>
                    </a>
                </div>
            </section>
        </main>
    </PublicLayout>
</template>
