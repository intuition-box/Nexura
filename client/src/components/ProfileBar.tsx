"use client";

import { useState, useEffect } from "react";
import { Button } from "./ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "./ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import { User, Trophy, LogOut } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useToast } from "../hooks/use-toast";
import { useAuth } from "../lib/auth";
import { useWallet } from "../hooks/use-wallet";
import { apiRequest } from "../lib/queryClient";
import SignUpPopup from "./SignUpPopup";
import DailyCheckInModal from "./DailyCheckInModal";
import NetworkButton from "./NetworkButton";
import XPRewardPopup from "./XPRewardPopup";
import { useTestAppFeature } from "./DevAccessGate";


// --- LEVELS ---
const LEVELS = [
  { name: "Trail Initiate", xp: 1000 },
  { name: "Pathfinder", xp: 3000 },
  { name: "Scout of Lore", xp: 6000 },
  { name: "Relic Runner", xp: 10000 },
  { name: "Rune Raider", xp: 15000 },
  { name: "Vault Server", xp: 20000 },
  { name: "Crypt Diver", xp: 30000 },
  { name: "Temple Warden", xp: 40000 },
  { name: "Relic Master", xp: 50000 },
  { name: "Nexon Vanguard", xp: 65000 },
];

function getLevelByXp(currentXp: number) {
  for (let i = 0; i < LEVELS.length; i++) {
    const nextLevel = LEVELS[i + 1];
    if (currentXp <= LEVELS[i].xp && (!nextLevel || currentXp < nextLevel.xp)) return { ...LEVELS[i], index: i + 1 };
  }
  return { ...LEVELS[LEVELS.length - 1], index: LEVELS.length };
}

const DailySignInBadge = () => {
  const [isClaimed, setIsClaimed] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [countdown, setCountdown] = useState<string>("");

  useEffect(() => {
    const checkDailyStatus = async () => {
      try {
        const response = await apiRequest("GET", "/api/user/profile");
        const data = await response.json();
        const today = new Date().toISOString().split("T")[0];
        const lastSignIn = data.user?.lastSignInDate;
        setIsClaimed(today === lastSignIn);
      } catch {
        setIsClaimed(false);
      }
    };
    checkDailyStatus();
  }, []);

  useEffect(() => {
    if (isClaimed) {
      const updateCountdown = () => {
        const now = new Date();
        const tomorrow = new Date(now);
        tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
        tomorrow.setUTCHours(0, 0, 0, 0);
        const timeLeft = tomorrow.getTime() - now.getTime();
        if (timeLeft <= 0) {
          setIsClaimed(false);
          setCountdown("");
          return;
        }
        const hours = Math.floor(timeLeft / (1000 * 60 * 60));
        const minutes = Math.floor((timeLeft % (1000 * 60 * 60)) / (1000 * 60));
        const seconds = Math.floor((timeLeft % (1000 * 60)) / 1000);
        setCountdown(`${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`);
      };
      updateCountdown();
      const interval = setInterval(updateCountdown, 1000);
      return () => clearInterval(interval);
    }
  }, [isClaimed]);

  const handleCheckInSuccess = () => {
    setIsClaimed(true);
  };

  return (
    <>
      <button
        onClick={() => setModalOpen(true)}
        className={`flex items-center gap-2 glass glass-hover px-3 py-1.5 sm:px-4 sm:py-2 rounded-full transition-all cursor-pointer ${isClaimed ? "opacity-60" : ""}`}
        title={isClaimed ? `Next check-in available in ${countdown}` : "Click to check in daily"}
      >
        <img
          src="/daily.png"
          alt="Daily Check In"
          className={`w-4 h-4 ${isClaimed ? "grayscale" : ""}`}
        />
        <span className="text-xs sm:text-sm font-medium text-white hidden sm:inline">
          {isClaimed ? (countdown || "Claimed") : "Daily Check In"}
        </span>
      </button>
      <DailyCheckInModal
        open={modalOpen}
        onOpenChange={setModalOpen}
        onCheckInSuccess={handleCheckInSuccess}
      />
    </>
  );
};

export default function ProfileBar() {
  const { address, isConnected: walletConnected, connectWallet, disconnect } = useWallet();
  const { user, signOut } = useAuth();
  const connected = Boolean(user) || walletConnected;
  const displayName =
  user?.displayName ||
  user?.username ||
  user?.trustName ||
  null;
  const hasServerProfile = Boolean(user);
  const showProfile = useTestAppFeature("profile");
  const showCheckIn = useTestAppFeature("dailyCheckIn");

  const { name: levelName, index: levelNumber } = hasServerProfile
    ? getLevelByXp(user.xp ?? 0)
    : { ...LEVELS[0], index: 1 };

  const pathname = usePathname();
  const router = useRouter();
  const { toast } = useToast();
  const [showXpPopup, setShowXpPopup] = useState(false);
  const [flipped, setFlipped] = useState(false);

useEffect(() => {
  const interval = setInterval(() => setFlipped(prev => !prev), 5000);
  return () => clearInterval(interval);
}, []);

  const handleLogout = () => {
    signOut();
    try { localStorage.removeItem("nexura:wallet"); } catch { }
    // Clear lesson progress on logout
    try {
      localStorage.removeItem("tenor-lesson-steps");
      const keys = Object.keys(localStorage).filter(k => k.startsWith("learn-progress-"));
      keys.forEach(k => localStorage.removeItem(k));
    } catch { }
    try { disconnect?.(); } catch { }
    router.push("/discover");
    toast({ title: "Signed out", description: "Your session was cleared." });
  };

  const LevelBadge = () => (
    <Link href={showProfile ? "/profile" : "#"} onClick={e => { if (!showProfile) e.preventDefault(); }}>
      <div className="flex items-center gap-2 cursor-pointer glass glass-hover p-2 sm:px-4 rounded-full transition-all">
        <div className="relative w-8 h-8 rounded-full bg-gradient-to-br from-blue-500 to-purple-600 flex items-center justify-center shadow-[0_0_12px_rgba(99,102,241,0.6)]">
          <span className="text-white text-sm font-bold">{levelNumber}</span>
        </div>
        <div className="flex flex-col">
          <span className="text-xs text-white/50 font-medium">Level</span>
          <span className="text-xs sm:text-sm font-bold text-white">
  {levelName}
          </span>
        </div>
      </div>
    </Link>
  );

  const showLevelInHeader = hasServerProfile || walletConnected;

  return (
        <>
<div className="flex items-center gap-4">
  {/* XP Reward button - in flow with other buttons */}
  {hasServerProfile && pathname === "/portal-claims" && (
  <button
    onClick={() => setShowXpPopup(true)}
    className="bg-purple-600 text-white px-3 py-1.5 rounded-full shadow-lg hover:bg-purple-700 transition font-bold text-xs sm:text-sm"
  >
    🎉 XP Reward
  </button>
)}

  {/* Network Button */}
  {walletConnected && <NetworkButton />}

  {/* Always visible badges */}
  {hasServerProfile && showCheckIn && <DailySignInBadge />}
  {showLevelInHeader && <LevelBadge />}


      {hasServerProfile ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <div className="relative">
              <Button
                variant="ghost"
                className="relative h-12 w-12 sm:h-16 sm:w-16 rounded-full p-0 transition-transform duration-200 hover:scale-[1.05] active:scale-95"
                data-testid="profile-dropdown"
              >
                <Avatar className="h-12 w-12 sm:h-16 sm:w-16 border-2 border-border">
                  <AvatarImage src={user.profilePic ?? ""} />
                  <AvatarFallback className="bg-primary text-primary-foreground">
                    <User className="h-6 w-6" />
                  </AvatarFallback>
                  <div className="absolute bottom-0 left-0 w-3 h-3 bg-green-500 border-2 border-background rounded-full z-0"></div>
                </Avatar>
              </Button>
              {/* <div className="absolute top-1 right-1 bg-background/90 border border-border rounded px-1.5 py-0.5 text-xs font-bold text-foreground z-10" data-testid="text-level">
                Lv{levelNumber} - {levelName}
              </div> */}
            </div>
          </DropdownMenuTrigger>
          <DropdownMenuContent className="profile-menu w-56 sm:w-64 p-2 glass rounded-2xl sm:rounded-3xl border-white/10 animate-in fade-in zoom-in-95 duration-150"
            align="end" data-testid="profile-dropdown-menu">
            <DropdownMenuItem className="cursor-default p-3 text-base text-white">
              <span>{displayName || (address ? `${address.slice(0, 6)}...${address.slice(-4)}` : 'No wallet connected')}</span>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            {showProfile && <DropdownMenuItem asChild>
              <Link href="/profile" className="w-full cursor-pointer p-3 text-base">
                <User className="mr-3 h-5 w-5" />
                <span>My Profile</span>
              </Link>
            </DropdownMenuItem>}
            {/* <DropdownMenuItem asChild>
              <Link href="/achievements" className="w-full cursor-pointer p-3 text-base">
                <Trophy className="mr-3 h-5 w-5" />
                <span>Achievements</span>
              </Link>
            </DropdownMenuItem> */}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={handleLogout} className="cursor-pointer p-3 text-base">
              <LogOut className="mr-3 h-5 w-5" />
              <span>Log Out</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : walletConnected ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" className="px-3 py-2">
              {displayName ? displayName : (address ? `${address.slice(0, 6)}...${address.slice(-4)}` : "Profile")}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="profile-menu w-48 p-2 glass rounded-3xl border-white/10">
            <DropdownMenuItem className="cursor-default p-2 text-base text-white">
              <span>{displayName || (address ? `${address.slice(0, 6)}...${address.slice(-4)}` : 'No wallet connected')}</span>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            {showProfile && <DropdownMenuItem asChild>
              <Link href="/profile" className="w-full cursor-pointer p-2 text-base">
                <User className="mr-3 h-4 w-4" />
                <span>Profile</span>
              </Link>
            </DropdownMenuItem>}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={handleLogout} className="cursor-pointer p-2 text-base">
              <LogOut className="mr-3 h-4 w-4" />
              <span>Log Out</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        <SignUpPopup mode="user" />
      )}
    </div>
{showXpPopup && (
  <XPRewardPopup
    forceShow={true}
    onClose={() => setShowXpPopup(false)}
  />
)}
    </>
  );
};