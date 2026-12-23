-- 4-bit counter
-- synchronous reset and enable, max = 1 at the highest count
library ieee;
use ieee.std_logic_1164.all;
use ieee.numeric_std.all;

entity counter is
  port (clk, rst, en : in  std_logic;
        q            : out std_logic_vector(3 downto 0);
        max          : out std_logic);
end entity;

architecture rtl of counter is
  signal cnt : unsigned(3 downto 0);
begin
  process (clk)
  begin
    if rising_edge(clk) then
      if rst = '1' then
        cnt <= (others => '0');
      elsif en = '1' then
        cnt <= cnt + 1;
      end if;
    end if;
  end process;

  q   <= std_logic_vector(cnt);
  max <= '1' when cnt = 15 else '0';
end architecture;
