// NOTE: This file now contains everything that was in your old App.jsx,
// but with the imports adjusted and the Firebase setup removed (since App.jsx now handles it).
import "./QuestionGenerator.css";
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { getFirestore, doc, setDoc, collection, query, getDocs, Timestamp } from 'firebase/firestore';

// We must declare this function here as it's a utility for reading files
const readFileContent = (file) => {   //read file return to its text form
    return new Promise((resolve, reject) => {
        const reader = new FileReader();  // Built-in browser API to read files locally without uploading them to a server.

        if (file.type === "application/pdf" && window.pdfjsLib) {  //Checks if the uploaded file is a PDF and if the pdfjsLib library is available.
            reader.onload = async (e) => {  //Extracts text content from every page of the PDF (up to 10,000 characters).
                try {
                    const typedarray = new Uint8Array(e.target.result);
                    const pdf = await window.pdfjsLib.getDocument({ data: typedarray }).promise;
                    let text = "";

                    for (let i = 1; i <= pdf.numPages; i++) {
                        const page = await pdf.getPage(i);
                        const content = await page.getTextContent();
                        // Only take 10,000 characters to stay within token limits for the AI call
                        text += content.items.map((item) => item.str).join(" ").slice(0, 10000);
                    }
                    resolve(text);
                } catch (err) {
                    console.error("PDF Reading Error:", err);
                    // Fallback for non-text or corrupted PDFs
                    resolve(`File Uploaded: ${file.name}. Unable to extract text. Proceeding with generic prompt.`);
                }
            };
            reader.readAsArrayBuffer(file);
        } else {
            // Fallback for DOC/DOCX/TXT (or if pdfjsLib is missing)
            reader.onload = (e) => {
                const text = e.target.result;
                resolve(text.slice(0, 10000));
            };
            reader.onerror = reject;
            reader.readAsText(file);
        }
    });
};

// We use the global Firebase instances initialized in App.jsx
const db = window.db;
const userId = window.userId;
const isAuthReady = window.isAuthReady;
const appId = window.appId;


// This function is the heart of the application logic
const callGeminiApi = async (resume, position, company, difficulty) => {
    // The apiKey is left as an empty string to be filled by the environment
    const apiKey = "AIzaSyBfna9oACEZk4_X_ujHLSrjwP77oaU3vnU"; 
    const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-09-2025:generateContent?key=${apiKey}`;
    
    // System instruction enforces a clean JSON output
    const systemPrompt = `You are a professional interview question generator. Read the resume and position details below and generate a list of exactly 5 unique, personalized interview questions as a JSON array ONLY.
    Each question object must strictly adhere to the following schema, and the 'difficulty' must match the preferred level.
    Schema: [{"text": "question text here", "category": "topic name (e.g., Technical, Behavioral)", "difficulty": "easy | medium | hard"}]
    Do not include any text, explanations, or markdown outside the final JSON array.
    `;
    
    const userQuery = `
    Generate 5 interview questions based on the following details.
    Target Position: ${position}
    Company: ${company || "General"}
    Preferred Difficulty: ${difficulty || "medium"}
    
    Resume Content:
    ---
    ${resume}
    ---
    `;

    const payload = {
        contents: [{ parts: [{ text: userQuery }] }],
        systemInstruction: { parts: [{ text: systemPrompt }] },
        // Use generationConfig to enforce JSON output (stricter enforcement)
        generationConfig: {
            responseMimeType: "application/json",
            responseSchema: {
                type: "ARRAY",
                items: {
                    type: "OBJECT",
                    properties: {
                        "text": { "type": "STRING", "description": "The interview question itself." },
                        "category": { "type": "STRING", "description": "The type of question, e.g., 'Technical', 'Behavioral', 'System Design'." },
                        "difficulty": { "type": "STRING", "description": "The level of difficulty: 'easy', 'medium', or 'hard'." }
                    },
                    required: ["text", "category", "difficulty"]
                }
            }
        }
    };

    const maxRetries = 3;
    for (let i = 0; i < maxRetries; i++) {
        try {
            const response = await fetch(apiUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });

            if (!response.ok) {
                if (response.status === 429 && i < maxRetries - 1) {
                    const delay = Math.pow(2, i) * 1000; // Exponential backoff (1s, 2s, 4s)
                    console.warn(`Rate limit hit (429). Retrying in ${delay / 1000}s...`);
                    await new Promise(resolve => setTimeout(resolve, delay));
                    continue; 
                }
                throw new Error(`API request failed with status ${response.status}`);
            }

            const result = await response.json();
            const jsonText = result.candidates?.[0]?.content?.parts?.[0]?.text;
            
            if (jsonText) {
                try {
                    // Gemini usually returns a clean JSON string when asked for a specific schema
                    const questions = JSON.parse(jsonText);
                    if (Array.isArray(questions) && questions.length > 0) {
                        return questions;
                    }
                } catch (e) {
                    console.error("Failed to parse clean JSON response:", e);
                    throw new Error("AI returned an invalid response format.");
                }
            }

            throw new Error("AI response was empty or malformed.");

        } catch (error) {
            console.error(`Attempt ${i + 1} failed:`, error.message);
            if (i === maxRetries - 1) throw error; // Re-throw on final failure
        }
    }
};

// Utility to save the results to Firestore
const saveResultsToFirestore = async (questions, position, userId) => {
    if (!db || !userId) {
        console.warn("Firestore not ready or user ID missing. Skipping save.");
        return;
    }

    try {
        const userDocRef = doc(collection(db, `/artifacts/${appId}/users/${userId}/interviewSessions`));
        await setDoc(userDocRef, {
            position: position,
            questions: questions,
            createdAt: Timestamp.fromDate(new Date()),
        });
        console.log("Session saved to Firestore successfully with ID:", userDocRef.id);
    } catch (e) {
        console.error("Error adding document to Firestore:", e);
    }
};

// Individual Question Card Component
const QuestionCard = React.memo(({ question, index }) => {
    const difficultyClass = (question.difficulty || 'medium').toLowerCase();
    
    return (
        <div className="bg-slate-800/70 p-4 sm:p-6 rounded-xl mb-4 border-l-4 border-indigo-400 shadow-lg 
                        hover:bg-slate-800 transition transform hover:scale-[1.01] animate-fadeIn" 
             style={{ animationDelay: `${index * 0.1}s` }}>
            <div className="flex justify-between items-start mb-2">
                <span className="text-sm font-semibold text-white bg-indigo-600 px-3 py-1 rounded-full">
                    Q{index + 1}
                </span>
                <span className={`text-xs font-bold px-3 py-1 rounded-full capitalize 
                    ${difficultyClass === 'easy' ? 'bg-green-600/20 text-green-400' : 
                      difficultyClass === 'medium' ? 'bg-yellow-600/20 text-yellow-400' : 
                      'bg-red-600/20 text-red-400'}`
                }>
                    {difficultyClass}
                </span>
            </div>
            <p className="text-base sm:text-lg text-slate-100 font-medium my-3">
                {question.text || 'No question text provided.'}
            </p>
            <p className="text-xs text-slate-400 border-t border-slate-700/50 pt-2">
                Category: {question.category || 'General'}
            </p>
        </div>
    );
});


// Main Question Generator Component
export default function QuestionGenerator() {
    const [uploadedFile, setUploadedFile] = useState(null);
    const [position, setPosition] = useState('');
    const [company, setCompany] = useState('');
    const [difficulty, setDifficulty] = useState('all');
    const [questions, setQuestions] = useState([]);
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState(null);
    const fileInputRef = React.useRef(null);
    
    // Use window globals for persistence
    const currentUserId = window.userId;
    const isReady = window.isAuthReady;


    // Memoize the file info component based on uploadedFile state
    const FileInfoComponent = useMemo(() => {
        if (!uploadedFile) return null;
        
        const removeFile = () => {
            setUploadedFile(null);
            setError(null);
            if (fileInputRef.current) fileInputRef.current.value = null;
        };

        return (
            <div className="flex items-center justify-between p-3 bg-indigo-900/40 border border-indigo-700/50 rounded-lg text-sm my-4 animate-fadeIn">
                <div className="flex items-center truncate">
                    <span className="text-xl mr-2">📄</span>
                    <strong className="text-indigo-200">File Ready:</strong> 
                    <span className="ml-2 truncate text-slate-200">{uploadedFile.name}</span>
                </div>
                <button 
                    onClick={removeFile} 
                    className="text-red-400 hover:text-red-300 transition p-1 rounded-full hover:bg-red-900/20"
                    aria-label="Remove uploaded file"
                >
                    <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>
                </button>
            </div>
        );
    }, [uploadedFile]);


    // Handle file changes from input or drag/drop
    const handleFile = useCallback((file) => {
        setError(null);
        if (!file) return;

        const validTypes = ['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'];
        const maxSize = 5 * 1024 * 1024; // 5MB

        if (!validTypes.includes(file.type)) {
            setError('Please upload a PDF or Word document (.pdf, .doc, .docx).');
            return;
        }
        if (file.size > maxSize) {
            setError('File size must be less than 5MB.');
            return;
        }
        setUploadedFile(file);
    }, []);

    // Function to handle the generation process
    const handleGenerate = useCallback(async () => {
        if (!uploadedFile) {
            setError('Please upload your resume file first.');
            return;
        }
        if (!position.trim()) {
            setError('Please enter the target position.');
            return;
        }

        setIsLoading(true);
        setQuestions([]);
        setError(null);

        try {
            // 1. Read File Content
            const resumeText = await readFileContent(uploadedFile);
            
            // 2. Call Gemini API
            const newQuestions = await callGeminiApi(resumeText, position, company, difficulty);
            
            setQuestions(newQuestions);

            // 3. Save Results (optional, for demoing Firebase)
            if (isReady && currentUserId && newQuestions.length > 0) {
                 await saveResultsToFirestore(newQuestions, position, currentUserId);
            }


        } catch (err) {
            console.error('Generation Error:', err);
            setError(err.message || 'Failed to generate questions due to a server error. Please try again.');
            setQuestions([]);
        } finally {
            setIsLoading(false);
        }
    }, [uploadedFile, position, company, difficulty, isReady, currentUserId]);


    // Drag and Drop Handlers (useCallback ensures function identity)
    const onDragOver = useCallback((e) => {
        e.preventDefault();
        e.currentTarget.classList.add('border-indigo-500', 'bg-indigo-900/30');
    }, []);

    const onDragLeave = useCallback((e) => {
        e.preventDefault();
        e.currentTarget.classList.remove('border-indigo-500', 'bg-indigo-900/30');
    }, []);

    const onDrop = useCallback((e) => {
        e.preventDefault();
        e.currentTarget.classList.remove('border-indigo-500', 'bg-indigo-900/30');
        const file = e.dataTransfer.files[0];
        if (file) handleFile(file);
    }, [handleFile]);


    return (
    <div className="container ai-interview-container mx-auto max-w-4xl p-4 sm:p-6 lg:p-8 relative z-10">
        <header className="ai-header text-center my-8">
            <h1 className="ai-title text-4xl sm:text-5xl font-extrabold mb-2 
                bg-clip-text text-transparent bg-gradient-to-r from-indigo-300 to-purple-400 drop-shadow-lg"> 
                AI Interview Question Generator
            </h1>
            <p className="ai-subtitle text-lg sm:text-xl text-slate-300">
                Get personalized questions based on your resume and target role.
            </p>
        </header>

        <div className="main-card ai-main-card bg-slate-900/70 backdrop-blur-md rounded-3xl p-6 sm:p-10 shadow-2xl border border-slate-700/50">
            
            {/* Error Message */}
            {error && (
                <div className="ai-error bg-red-900/50 text-red-300 p-4 rounded-lg mb-6 border border-red-700 animate-fadeIn">
                    <strong className="font-bold">Error:</strong> {error}
                </div>
            )}

            {/* Upload Section */}
            <h2 className="section-title text-2xl font-semibold mb-4 text-indigo-300 border-b border-slate-700/50 pb-2">
                1. Upload Resume
            </h2>
            <div 
                className={`upload-area ${uploadedFile ? 'uploaded' : ''} p-10 text-center border-3 border-dashed rounded-xl transition cursor-pointer`}
                onDragOver={onDragOver}
                onDragLeave={onDragLeave}
                onDrop={onDrop}
                onClick={() => fileInputRef.current?.click()}
            >
                <div className="upload-icon text-4xl mb-2">📄</div>
                <h3 className="upload-text text-xl font-medium text-slate-200">
                    Drop your file here or click to browse
                </h3>
                <p className="upload-sub text-slate-400 text-sm mt-1">
                    Supports PDF, DOC, DOCX (Max 5MB)
                </p>
                <input 
                    type="file" 
                    ref={fileInputRef} 
                    accept=".pdf,.doc,.docx" 
                    className="hidden" 
                    onChange={(e) => handleFile(e.target.files[0])} 
                />
            </div>
            <div className="file-info-container">{FileInfoComponent}</div>

            {/* Inputs Section */}
            <h2 className="section-title text-2xl font-semibold mt-8 mb-4 text-indigo-300 border-b border-slate-700/50 pb-2">
                2. Define Target
            </h2>
            
            <div className="ai-input-section space-y-6">
                <div className="input-group">
                    <label htmlFor="position" className="block text-sm font-medium text-slate-300 mb-1">Target Position (Required)</label>
                    <input 
                        id="position" 
                        type="text" 
                        value={position}
                        onChange={(e) => setPosition(e.target.value)}
                        placeholder="e.g., Senior Frontend Developer" 
                        className="input-text w-full p-3 bg-slate-800 border border-slate-700 rounded-lg text-white focus:ring-indigo-500 focus:border-indigo-500 transition"
                    />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="input-group">
                        <label htmlFor="company" className="block text-sm font-medium text-slate-300 mb-1">Company Name (Optional)</label>
                        <input 
                            id="company" 
                            type="text" 
                            value={company}
                            onChange={(e) => setCompany(e.target.value)}
                            placeholder="e.g., Google, Amazon" 
                            className="input-text w-full p-3 bg-slate-800 border border-slate-700 rounded-lg text-white focus:ring-indigo-500 focus:border-indigo-500 transition"
                        />
                    </div>
                    <div className="input-group">
                        <label htmlFor="difficulty" className="block text-sm font-medium text-slate-300 mb-1">Difficulty Level</label>
                        <select 
                            id="difficulty"
                            value={difficulty}
                            onChange={(e) => setDifficulty(e.target.value)}
                            className="input-select w-full p-3 bg-slate-800 border border-slate-700 rounded-lg text-white appearance-none cursor-pointer focus:ring-indigo-500 focus:border-indigo-500 transition"
                            style={{backgroundImage: 'linear-gradient(45deg, transparent 50%, #6366f1 50%), linear-gradient(135deg, #6366f1 50%, transparent 50%)', backgroundPosition: 'calc(100% - 20px) calc(1em + 2px), calc(100% - 15px) calc(1em + 2px)', backgroundSize: '5px 5px, 5px 5px', backgroundRepeat: 'no-repeat'}}
                        >
                            <option value="all" className="text-indigo-400">All Levels</option>
                            <option value="easy" className="text-green-400">Easy</option>
                            <option value="medium" className="text-yellow-400">Medium</option>
                            <option value="hard" className="text-red-400">Hard</option>
                        </select>
                    </div>
                </div>
            </div>

            {/* Generate Button */}
            <div className="btn-container flex justify-center mt-10">
                <button 
                    onClick={handleGenerate} 
                    disabled={isLoading || !uploadedFile || !position}
                    className="btn generate-btn bg-gradient-to-r from-indigo-600 to-purple-600 text-white font-bold py-3 px-8 rounded-xl text-lg 
                               shadow-xl shadow-indigo-500/30 hover:shadow-indigo-500/60 transition duration-300 disabled:opacity-50 disabled:cursor-not-allowed 
                               relative overflow-hidden group min-w-[250px]"
                >
                    {isLoading ? (
                        <div className="flex items-center space-x-2">
                            <svg className="animate-spin h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                            </svg>
                            <span>Generating...</span>
                        </div>
                    ) : (
                        <span className="flex items-center justify-center">
                            ✨ Generate 5 Questions
                        </span>
                    )}
                    <span className="absolute inset-0 bg-white opacity-0 group-hover:opacity-10 transition-opacity"></span>
                </button>
            </div>

            {/* Results Section */}
            {questions.length > 0 && (
                <div className="results-section mt-12 animate-fadeIn">
                    <h2 className="section-title text-3xl font-bold mb-6 text-purple-300 border-b border-purple-700/50 pb-3">
                        Your Personalized Questions ({questions.length})
                    </h2>
                    <div className="question-list space-y-4">
                        {questions.map((q, index) => (
                            <QuestionCard key={index} question={q} index={index} />
                        ))}
                    </div>
                </div>
            )}
        </div>
    </div>
);

}
