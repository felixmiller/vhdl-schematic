-- Accumulator
-- adder, multiplexer, comparator, gates and a sub-entity:
-- every kind of element the schematic draws
library ieee;
use ieee.std_logic_1164.all;

entity parity is
  port (d : in std_logic_vector(3 downto 0); p : out std_logic);
end entity;

architecture rtl of parity is
begin
  p <= xor d;
end architecture;

library ieee;
use ieee.std_logic_1164.all;
use ieee.numeric_std.all;

entity accu is
  port (clk, rst, en, sel : in  std_logic;
        a, b              : in  unsigned(3 downto 0);
        sum               : out unsigned(3 downto 0);
        big, par, flag    : out std_logic);
end entity;

architecture rtl of accu is
  signal acc, operand : unsigned(3 downto 0);
  signal acc_v        : std_logic_vector(3 downto 0);
begin
  operand <= a when sel = '1' else b;

  process (clk)
  begin
    if rising_edge(clk) then
      if rst = '1' then
        acc <= (others => '0');
      elsif en = '1' then
        acc <= acc + operand;
      end if;
    end if;
  end process;

  sum   <= acc;
  big   <= '1' when acc > 9 else '0';
  flag  <= (a(0) and b(0)) or not sel;
  acc_v <= std_logic_vector(acc);
  u_par : entity work.parity port map (d => acc_v, p => par);
end architecture;
