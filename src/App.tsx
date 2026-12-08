import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";

export default function App() {
  const [progress, setProgress] = useState(0);

  return (
    <div className="flex h-screen flex-col bg-background text-foreground">
      {/* 顶栏 */}
      <header className="flex h-[60px] items-center gap-3 border-b border-border px-5">
        <span className="text-[15px] font-semibold tracking-tight">StemBox</span>
        <Badge variant="secondary" className="text-[11px] font-medium">
          v0.1.0
        </Badge>
        <span className="flex-1" />
        <Button variant="outline" size="sm">
          关于
        </Button>
      </header>

      {/* 主体 */}
      <main className="flex flex-1 gap-4 p-4">
        <Card className="w-[336px] shrink-0">
          <CardHeader>
            <CardTitle className="text-sm">分离设置</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <Button className="w-full">选择音频文件</Button>
            <Button variant="outline" className="w-full">
              开始分离
            </Button>
          </CardContent>
        </Card>

        <Card className="flex-1">
          <CardHeader>
            <CardTitle className="text-sm">生成文件</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
              <Progress value={progress} className="h-full" />
            </div>
            <p className="text-xs text-muted-foreground">
              骨架已就绪：Tauri + React + TypeScript + Tailwind + shadcn/ui
            </p>
            <Button variant="ghost" size="sm" onClick={() => setProgress((v) => (v + 10) % 100)}>
              测试进度条
            </Button>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
