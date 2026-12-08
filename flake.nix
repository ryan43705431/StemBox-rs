{
  description = "StemBox-rs 开发环境";

  inputs.nixpkgs.url = "https://channels.nixos.org/nixos-unstable/nixexprs.tar.zst";

  outputs = { self, nixpkgs }:
    let
      system = "x86_64-linux";
      pkgs = import nixpkgs { inherit system; };
    in {
      devShells.${system}.default = pkgs.mkShell {
        packages = with pkgs; [
          # Rust / Node
          pkg-config
          rustc
          cargo
          nodejs
          pnpm

          # Tauri 在 Linux 上的运行时依赖
          webkitgtk_4_1        # Tauri v2 默认；若与系统 GNOME 冲突可换 webkitgtk_6_0
          gtk3
          libsoup_3
          librsvg
          libappindicator-gtk3 # 托盘图标（可选）

          # Rust 依赖用到的构建期库
          openssl              # ureq/native-tls（模型下载）
          xz                   # @tauri-apps/cli 的预编译原生绑定链接了 liblzma
        ];

        # 让预编译的 .node 绑定能找到 liblzma
        LD_LIBRARY_PATH = pkgs.lib.makeLibraryPath [ pkgs.xz ];

        shellHook = ''
          echo "StemBox-rs 开发环境：rustc $(rustc -V | cut -d' ' -f2) / node $(node -v)"
        '';
      };
    };
}
