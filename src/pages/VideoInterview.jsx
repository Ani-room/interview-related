// VideoInterview.jsx
import "./VideoInterview.css";

import React, { useState, useEffect, useRef } from "react";


export default function VideoInterview() {
  const videoRef = useRef(null);
  const [stream, setStream] = useState(null);
  const [isInterviewRunning, setIsInterviewRunning] = useState(false);
  const [currentQuestion, setCurrentQuestion] = useState(null);
  const [interviewLog, setInterviewLog] = useState([]);

  const generatedQuestions = [
    { text: "Tell me about yourself." },
    { text: "Why should we hire you?" },
    { text: "Describe a challenging project you worked on." },
  ];

  // 🎥 Setup Camera & Mic
  useEffect(() => {
    if (!isInterviewRunning) return;

    const startStream = async () => {
      try {
        const mediaStream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: true,
        });
        setStream(mediaStream);
        if (videoRef.current) videoRef.current.srcObject = mediaStream;

        askNextQuestion(mediaStream);
      } catch (err) {
        console.error("Camera/Mic error:", err);
        setInterviewLog((prev) => [
          ...prev,
          { role: "System", text: "Camera or mic access denied." },
        ]);
        setIsInterviewRunning(false);
      }
    };

    const askNextQuestion = () => {
      const q =
        generatedQuestions.length > 0
          ? generatedQuestions[0]
          : { text: "Please introduce yourself." };
      setCurrentQuestion(q.text);
      setInterviewLog((prev) => [...prev, { role: "AI", text: q.text }]);
    };

    startStream();

    return () => {
      if (stream) {
        stream.getTracks().forEach((track) => track.stop());
        setStream(null);
      }
    };
  }, [isInterviewRunning]);

  const startInterview = () => {
    setInterviewLog([]);
    setIsInterviewRunning(true);
  };

  const stopInterview = () => {
    setIsInterviewRunning(false);
  };

  return (
    <div className="container mx-auto max-w-6xl p-4 sm:p-6 lg:p-8 relative z-10">
      <h1 className="text-3xl font-bold text-center mb-6 text-white">
        Virtual Interview Practice
      </h1>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* 🎥 Video Section */}
        <div className="lg:col-span-2 bg-slate-900/70 p-4 rounded-xl shadow-2xl border border-slate-700/50">
          <h2 className="text-xl font-semibold mb-4 text-indigo-300 border-b border-slate-700/50 pb-2">
            Your Feed
          </h2>
          <div className="aspect-video bg-slate-800 rounded-lg overflow-hidden relative">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="w-full h-full object-cover"
            />
            {!isInterviewRunning && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-900/90 text-white">
                <p className="mb-4 text-lg">Click below to start your session.</p>
                <button
                  onClick={startInterview}
                  className="bg-green-600 text-white font-bold py-3 px-8 rounded-xl text-lg hover:bg-green-700 transition shadow-lg"
                >
                  Start Camera & Interview
                </button>
              </div>
            )}
            {isInterviewRunning && currentQuestion && (
              <div className="absolute bottom-0 left-0 right-0 bg-slate-900/70 p-4 text-white">
                <strong className="text-purple-400">AI Interviewer:</strong>{" "}
                {currentQuestion}
              </div>
            )}
          </div>

          {isInterviewRunning && (
            <div className="mt-4 flex justify-center">
              <button
                onClick={stopInterview}
                className="bg-red-600 text-white font-bold py-2 px-6 rounded-lg hover:bg-red-700 transition"
              >
                End Session
              </button>
            </div>
          )}
        </div>

        {/* 📜 Log Section */}
        <div className="lg:col-span-1 bg-slate-900/70 p-4 rounded-xl shadow-2xl border border-slate-700/50 flex flex-col h-[600px] lg:h-auto">
          <h2 className="text-xl font-semibold mb-4 text-indigo-300 border-b border-slate-700/50 pb-2">
            Interview Log
          </h2>
          <div className="flex-grow overflow-y-auto space-y-3 p-2 bg-slate-800 rounded-lg">
            {interviewLog.map((log, index) => (
              <div
                key={index}
                className={`p-3 rounded-lg ${
                  log.role === "AI"
                    ? "bg-indigo-900/50 border-l-4 border-indigo-400"
                    : "bg-slate-700/50"
                }`}
              >
                <strong
                  className={`${
                    log.role === "AI" ? "text-indigo-300" : "text-slate-300"
                  }`}
                >
                  {log.role}:
                </strong>{" "}
                {log.text}
              </div>
            ))}
          </div>

          <a
            href="/generator"
            className="mt-4 text-center bg-slate-700 text-slate-300 font-bold py-2 px-6 rounded-lg hover:bg-slate-600 transition"
          >
            ← Back to Question Generator
          </a>
        </div>
      </div>
    </div>
  );
}
