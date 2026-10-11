return {
  {
    "catppuccin/nvim",
    name = "catppuccin",
    version = "2.*",
    config = true,
    -- config = function()
    --   require("catppuccin").setup({})
    --   vim.cmd("colorscheme catppuccin-frappe")
    --   local frappe = require("catppuccin.palettes").get_palette("frappe")
    --
    --   vim.api.nvim_set_hl(0, "SpellBad", { underline = true, foreground = frappe.red, bold = true })
    --   vim.api.nvim_set_hl(0, "SpellCap", { underline = true, foreground = frappe.yellow })
    --   vim.api.nvim_set_hl(0, "SpellLocal", { underline = true, foreground = frappe.blue })
    --   vim.api.nvim_set_hl(0, "SpellRare", { underline = true, foreground = frappe.green })
    -- end,
  },
  {
    "zenbones-theme/zenbones.nvim",
    dependencies = "rktjmp/lush.nvim",
    lazy = false,
    priority = 1000,
    config = function()
      vim.opt.termguicolors = true
      vim.cmd("colorscheme seoulbones")
    end,
  },
}
