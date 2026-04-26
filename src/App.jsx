import { BrowserRouter as Router, Routes, Route, Link } from "react-router-dom";
import QuestionGenerator from "./pages/QuestionGenerator";
import VideoInterview from "./pages/VideoInterview";

function App() {
  return (
    <Router>
      <nav className="p-4 bg-slate-900/90 shadow-xl sticky top-0 z-20">
        <div className="max-w-6xl mx-auto flex justify-between items-center">
          <Link to="/" className="text-xl font-bold text-white hover:text-indigo-400 transition">
            Interview Prep AI
          </Link>
          <div className="flex space-x-4">
            <Link
              to="/generator"
              className="text-sm sm:text-base px-3 py-1 rounded-md bg-slate-800 text-slate-300 hover:bg-slate-700"
            >
              📄 Generator
            </Link>
            <Link
              to="/interview"
              className="text-sm sm:text-base px-3 py-1 rounded-md bg-slate-800 text-slate-300 hover:bg-slate-700"
            >
              🎥 Start Practice
            </Link>
          </div>
        </div>
      </nav>

      <Routes>
        <Route path="/" element={<QuestionGenerator />} />
        <Route path="/generator" element={<QuestionGenerator />} />
        <Route path="/interview" element={<VideoInterview />} />
      </Routes>
    </Router>
  );
}

export default App;
